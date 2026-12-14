import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/platform/config/env.js';
import { createApp } from '../src/platform/http/app.js';
import { createLogger } from '../src/platform/logging/logger.js';

const env = loadEnv({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  CORS_ORIGINS: 'http://localhost:5173',
  SESSION_SECRET: 'x'.repeat(40),
});
const logger = createLogger(env);

describe('API base', () => {
  it('/health/live responde ok y devuelve x-request-id', async () => {
    const app = createApp({ env, logger, checkDatabase: () => Promise.resolve() });
    const res = await request(app).get('/api/v1/health/live');
    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('/health/ready devuelve problem+json 500 si la BD falla, sin filtrar detalles', async () => {
    const app = createApp({
      env,
      logger,
      checkDatabase: () => Promise.reject(new Error('password=secreto')),
    });
    const res = await request(app).get('/api/v1/health/ready');
    expect(res.status).toBe(500);
    expect(res.type).toBe('application/problem+json');
    expect(JSON.stringify(res.body)).not.toContain('secreto');
  });

  it('ruta desconocida devuelve 404 RFC 9457', async () => {
    const app = createApp({ env, logger, checkDatabase: () => Promise.resolve() });
    const res = await request(app).get('/api/v1/no-existe');
    expect(res.status).toBe(404);
    const body = res.body as { code?: string };
    expect(body.code).toBe('NOT_FOUND');
  });

  it('CORS no refleja orígenes no autorizados', async () => {
    const app = createApp({ env, logger, checkDatabase: () => Promise.resolve() });
    const res = await request(app)
      .get('/api/v1/health/live')
      .set('Origin', 'https://malicioso.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
