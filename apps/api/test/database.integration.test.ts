import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { loadDotenvFile } from '../src/platform/config/load-dotenv.js';
import { loadEnv } from '../src/platform/config/env.js';
import { createApp } from '../src/platform/http/app.js';
import { createLogger } from '../src/platform/logging/logger.js';

/**
 * Pruebas de integración contra PostgreSQL real. Se activan con RUN_DB_TESTS=true.
 * Son NO destructivas: cada escritura ocurre dentro de un bloque DO que termina en una excepción,
 * por lo que PostgreSQL revierte todo. Solo se ejecutan contra bases de la lista permitida.
 */
const enabled = process.env.RUN_DB_TESTS === 'true';
if (enabled) loadDotenvFile(resolve(import.meta.dirname, '../../../.env'));

const ALLOWED_DATABASES = ['plataforma_app', 'plataforma_test'];
const ROLLBACK = 'ROLLBACK_OK';

const INSERT_AUDIT =
  "insert into audit_log(id, actor_type, action, entity_type) values (gen_random_uuid(), 'SYSTEM', 'prueba-integracion', 'x')";

/** Envuelve sentencias en un bloque DO que SIEMPRE termina revirtiendo (excepción ROLLBACK_OK). */
function rolledBack(statements: string): string {
  return `do $$ begin ${statements} raise exception '${ROLLBACK}'; end $$`;
}

const SPATIAL_SQL = `
do $$
declare
  v_region uuid := gen_random_uuid();
  v_city uuid := gen_random_uuid();
  v_inside int;
  v_outside int;
begin
  insert into region(id, country_code, name, slug)
  values (v_region, 'PE', 'Ayacucho', 'ayacucho-prueba');
  insert into city(id, region_id, name, slug, timezone, currency, bounds)
  values (v_city, v_region, 'Ayacucho', 'ayacucho-prueba', 'America/Lima', 'PEN',
    ST_GeogFromText('POLYGON((-74.30 -13.25, -74.15 -13.25, -74.15 -13.05, -74.30 -13.05, -74.30 -13.25))'));
  select count(*) into v_inside from city
    where id = v_city and ST_Covers(bounds, ST_GeogFromText('POINT(-74.2239 -13.1588)'));
  select count(*) into v_outside from city
    where id = v_city and ST_Covers(bounds, ST_GeogFromText('POINT(-77.0428 -12.0464)'));
  if v_inside <> 1 or v_outside <> 0 then
    raise exception 'consulta espacial incorrecta: dentro=%, fuera=%', v_inside, v_outside;
  end if;
  raise exception '${ROLLBACK}';
end $$`;

const EMAIL_UNIQUE_SQL = `
do $$
begin
  insert into "user"(id, email, email_normalized, display_name, updated_at)
  values (gen_random_uuid(), 'A@x.com', 'a@x.com', 'A', now());
  begin
    insert into "user"(id, email, email_normalized, display_name, updated_at)
    values (gen_random_uuid(), 'a@X.com', 'a@x.com', 'B', now());
    raise exception 'DEBIO_FALLAR_POR_EMAIL_DUPLICADO';
  exception when unique_violation then
    null;
  end;
  raise exception '${ROLLBACK}';
end $$`;

describe.skipIf(!enabled)('base de datos (integración, no destructiva)', () => {
  let client: PrismaClient | undefined;

  function db(): PrismaClient {
    if (!client) throw new Error('Cliente de base de datos no inicializado');
    return client;
  }

  beforeAll(() => {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL no está definida');
    const database = new URL(url).pathname.slice(1);
    if (!ALLOWED_DATABASES.includes(database)) {
      throw new Error(`Base no permitida para pruebas de integración: ${database}`);
    }
    client = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  });

  afterAll(async () => {
    await client?.$disconnect();
  });

  it('tiene instaladas las extensiones requeridas', async () => {
    const rows = await db().$queryRaw<{ extname: string }[]>`select extname from pg_extension`;
    const names = rows.map((row) => row.extname);
    expect(names).toEqual(expect.arrayContaining(['postgis', 'pg_trgm', 'unaccent', 'btree_gist']));
  });

  it('tiene las migraciones del repositorio aplicadas y terminadas', async () => {
    const rows = await db().$queryRaw<{ migration_name: string; ok: boolean }[]>`
      select migration_name, (finished_at is not null and rolled_back_at is null) as ok
      from _prisma_migrations order by migration_name`;
    const names = rows.map((row) => row.migration_name.replace(/^\d+_/, ''));
    expect(names).toEqual(
      expect.arrayContaining(['extensions', 'foundation', 'audit_log_immutable']),
    );
    expect(rows.every((row) => row.ok)).toBe(true);
  });

  it('permite INSERT en audit_log (se revierte)', async () => {
    const sql = rolledBack(`${INSERT_AUDIT};`);
    await expect(db().$executeRawUnsafe(sql)).rejects.toThrow(ROLLBACK);
  });

  it('rechaza UPDATE en audit_log', async () => {
    const sql = rolledBack(
      `${INSERT_AUDIT}; update audit_log set action = 'y' where action = 'prueba-integracion';`,
    );
    await expect(db().$executeRawUnsafe(sql)).rejects.toThrow(/append-only/);
  });

  it('rechaza DELETE en audit_log', async () => {
    const sql = rolledBack(
      `${INSERT_AUDIT}; delete from audit_log where action = 'prueba-integracion';`,
    );
    await expect(db().$executeRawUnsafe(sql)).rejects.toThrow(/append-only/);
  });

  it('rechaza TRUNCATE en audit_log', async () => {
    await expect(
      db().$transaction(async (tx) => {
        await tx.$executeRawUnsafe('truncate audit_log');
        throw new Error('ROLLBACK_FORZADO_TRUNCATE');
      }),
    ).rejects.toThrow(/append-only/);
  });

  it('no deja filas de prueba en audit_log', async () => {
    const rows = await db().$queryRaw<{ n: number }[]>`
      select count(*)::int as n from audit_log where action = 'prueba-integracion'`;
    expect(rows[0]?.n).toBe(0);
  });

  it('resuelve consultas geoespaciales sobre geography (PostGIS)', async () => {
    await expect(db().$executeRawUnsafe(SPATIAL_SQL)).rejects.toThrow(ROLLBACK);
  });

  it('garantiza unicidad del email normalizado', async () => {
    await expect(db().$executeRawUnsafe(EMAIL_UNIQUE_SQL)).rejects.toThrow(ROLLBACK);
  });

  it('soporta búsqueda en español sin acentos y por similitud', async () => {
    const rows = await db().$queryRaw<{ fts: boolean; trgm: boolean }[]>`
      select
        to_tsvector('spanish', unaccent('Picantería típica ayacuchana'))
          @@ plainto_tsquery('spanish', unaccent('picanteria')) as fts,
        similarity('ayacucho', 'ayacuco') > 0.3 as trgm`;
    expect(rows[0]).toEqual({ fts: true, trgm: true });
  });

  it('/health/ready responde 200 con la base real', async () => {
    const env = loadEnv({
      NODE_ENV: 'test',
      DATABASE_URL: process.env.DATABASE_URL,
      CORS_ORIGINS: 'http://localhost:5173',
      SESSION_SECRET: 'x'.repeat(40),
    });
    const app = createApp({
      env,
      logger: createLogger(env),
      checkDatabase: async () => {
        await db().$queryRaw`select 1`;
      },
    });
    const res = await request(app).get('/api/v1/health/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});
