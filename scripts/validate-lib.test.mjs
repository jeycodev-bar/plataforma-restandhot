import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { after, before, describe, it } from 'node:test';
import {
  databaseNameFromUrl,
  evaluateDatabaseSources,
  httpRequest,
  isAllowedQueryDatabase,
  isOwnedRestoreDbName,
  isPortFree,
  isSafeAdminSql,
  makeRunId,
  markerBelongsToValidator,
  parseDotenv,
  redact,
  Report,
  runChain,
  sensitiveValues,
  SQL_LIST_OWNED_DBS,
  sqlCreateOwnedDb,
  sqlDropOwnedDb,
  sqlMarkOwnedDb,
  sqlReadMarker,
  tail,
  tryHttp,
  waitFor,
} from './validate-lib.mjs';

describe('redact', () => {
  it('oculta secretos conocidos, URLs de conexión y asignaciones de contraseñas', () => {
    const text =
      'url postgresql://user:clave-larga@localhost:5432/db y SESSION_SECRET=abcdef123456 y clave-larga';
    const out = redact(text, ['clave-larga']);
    assert.ok(!out.includes('clave-larga'));
    assert.ok(!out.includes('abcdef123456'));
    assert.ok(out.includes('postgresql://***'));
  });

  it('ignora secretos demasiado cortos para no destruir el texto', () => {
    assert.equal(redact('a b c', ['a']), 'a b c');
  });
});

describe('utilidades de entorno', () => {
  it('parseDotenv y sensitiveValues', () => {
    const env = parseDotenv(
      'PORT=3000\nSESSION_SECRET=secreto-largo\nDATABASE_URL=postgresql://a:b@h/db\n',
    );
    assert.equal(env.PORT, '3000');
    assert.deepEqual(sensitiveValues(env).sort(), ['postgresql://a:b@h/db', 'secreto-largo']);
  });

  it('databaseNameFromUrl extrae el nombre de la base', () => {
    assert.equal(
      databaseNameFromUrl('postgresql://u:p@localhost:5432/plataforma_app'),
      'plataforma_app',
    );
  });

  it('tail devuelve las últimas líneas', () => {
    assert.equal(tail('1\n2\n3\n4\n', 2), '3\n4');
  });
});

describe('httpRequest contra un servidor local', () => {
  let server;
  let base;

  before(async () => {
    server = createServer((req, res) => {
      if (req.url === '/lento') return; // nunca responde: prueba el tiempo de espera
      res.setHeader('content-type', 'application/json');
      res.setHeader('x-origen-recibido', req.headers.origin ?? 'ninguno');
      res.statusCode = req.url === '/error' ? 500 : 200;
      res.end(JSON.stringify({ status: 'ok' }));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => {
    server.closeAllConnections();
    server.close();
  });

  it('lee estado, cabeceras y JSON, y envía la cabecera Origin', async () => {
    const res = await httpRequest(`${base}/live`, { headers: { Origin: 'https://x.example' } });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json(), { status: 'ok' });
    assert.equal(res.headers['x-origen-recibido'], 'https://x.example');
  });

  it('resuelve (no rechaza) con estados 5xx', async () => {
    assert.equal((await httpRequest(`${base}/error`)).status, 500);
  });

  it('rechaza por tiempo de espera y tryHttp devuelve status 0', async () => {
    await assert.rejects(httpRequest(`${base}/lento`, { timeoutMs: 200 }));
    const res = await tryHttp(`${base}/lento`, { timeoutMs: 200 });
    assert.equal(res.status, 0);
  });

  it('tryHttp devuelve status 0 si no hay servidor', async () => {
    assert.equal((await tryHttp('http://127.0.0.1:1/', { timeoutMs: 500 })).status, 0);
  });
});

describe('waitFor e isPortFree', () => {
  it('devuelve el valor cuando la condición se cumple', async () => {
    let n = 0;
    const value = await waitFor(() => (++n >= 3 ? 'listo' : false), {
      timeoutMs: 2000,
      intervalMs: 10,
    });
    assert.equal(value, 'listo');
  });

  it('devuelve false al vencer el plazo y tolera excepciones', async () => {
    const value = await waitFor(
      () => {
        throw new Error('x');
      },
      { timeoutMs: 100, intervalMs: 10 },
    );
    assert.equal(value, false);
  });

  it('detecta puertos ocupados y libres', async () => {
    const holder = createNetServer();
    await new Promise((resolve) => holder.listen(0, '127.0.0.1', resolve));
    const { port } = holder.address();
    assert.equal(await isPortFree(port), false);
    await new Promise((resolve) => holder.close(resolve));
    assert.equal(await isPortFree(port), true);
  });
});

describe('Report', () => {
  it('cuenta estados, genera Markdown y aplica el redactor', () => {
    const report = new Report({ redactor: (text) => text.replaceAll('SECRETO-123456', '***') });
    report.add('api', 'live', 'PASS');
    report.add('api', 'ready', 'FAIL', 'falló con SECRETO-123456');
    report.add('web', 'proxy', 'SKIP');
    assert.equal(report.count('PASS'), 1);
    assert.equal(report.failed.length, 1);
    const md = report.toMarkdown({ Node: 'v24' });
    assert.ok(md.includes('| api | ready | FAIL |'));
    assert.ok(md.includes('falló con ***'));
    assert.ok(!md.includes('SECRETO-123456'));
  });
});

const OK_URL = 'postgresql://u:p@localhost:5432/plataforma_app';

describe('identificadores y propiedad de bases temporales', () => {
  it('makeRunId usa fecha UTC y sufijo aleatorio', () => {
    assert.equal(
      makeRunId(new Date('2026-12-13T11:12:56.583Z'), 'a1b2c3'),
      '20261213111256_a1b2c3',
    );
  });

  it('solo reconoce como propios los nombres con el patrón completo', () => {
    assert.equal(isOwnedRestoreDbName('plataforma_restore_20261213111256_a1b2c3'), true);
    for (const name of [
      'plataforma',
      'plataforma_app',
      'plataforma_restore_20261213111256',
      'postgres',
      'plataforma_restore_20261213111256_a1b2c3; drop',
    ]) {
      assert.equal(isOwnedRestoreDbName(name), false, name);
    }
  });

  it('las sentencias administrativas no se pueden construir para bases ajenas', () => {
    const own = 'plataforma_restore_20261213111256_a1b2c3';
    assert.equal(sqlCreateOwnedDb(own), `CREATE DATABASE "${own}"`);
    assert.equal(sqlDropOwnedDb(own), `DROP DATABASE "${own}"`);
    assert.ok(sqlMarkOwnedDb(own, 'run1').includes("IS 'plataforma-validator:run1'"));
    assert.ok(sqlReadMarker(own).includes(`datname = '${own}'`));
    for (const build of [sqlCreateOwnedDb, sqlDropOwnedDb, sqlReadMarker]) {
      for (const foreign of ['plataforma', 'plataforma_app', 'postgres']) {
        assert.throws(() => build(foreign), /no permitido/, `${build.name}(${foreign})`);
      }
    }
  });

  it('una base solo es eliminable si su marca pertenece al arnés', () => {
    assert.equal(markerBelongsToValidator(' plataforma-validator:2026_x\n'), true);
    assert.equal(markerBelongsToValidator(''), false);
    assert.equal(markerBelongsToValidator('creada por el usuario'), false);
  });

  it('isAllowedQueryDatabase nunca admite la base original ni bases ajenas', () => {
    const own = 'plataforma_restore_20261213111256_a1b2c3';
    const owned = new Set([own]);
    assert.equal(isAllowedQueryDatabase('plataforma_app', 'plataforma_app', owned), true);
    assert.equal(isAllowedQueryDatabase(own, 'plataforma_app', owned), true);
    assert.equal(isAllowedQueryDatabase(own, 'plataforma_app', new Set()), false);
    for (const name of ['plataforma', 'postgres', 'otra']) {
      assert.equal(isAllowedQueryDatabase(name, 'plataforma_app', owned), false, name);
    }
  });
});

describe('evaluateDatabaseSources', () => {
  const base = { requiredDb: 'plataforma_app' };

  it('acepta .env y entorno coherentes que apuntan a plataforma_app', () => {
    const r = evaluateDatabaseSources({ ...base, shellUrl: OK_URL, fileUrl: OK_URL });
    assert.equal(r.ok, true);
    assert.deepEqual(r.notes, []);
  });

  it('acepta solo .env o solo entorno', () => {
    assert.equal(evaluateDatabaseSources({ ...base, fileUrl: OK_URL }).ok, true);
    assert.equal(
      evaluateDatabaseSources({ ...base, shellUrl: OK_URL }).effectiveSource,
      'variable de entorno',
    );
  });

  it('rechaza si la variable de entorno apunta a plataforma aunque .env esté bien', () => {
    const r = evaluateDatabaseSources({
      ...base,
      shellUrl: 'postgresql://u:p@localhost:5432/plataforma',
      fileUrl: OK_URL,
    });
    assert.equal(r.ok, false);
    assert.match(r.problems.join(' '), /variable de entorno.*"plataforma"/);
    assert.equal(r.effectiveUrl, 'postgresql://u:p@localhost:5432/plataforma');
  });

  it('rechaza si .env apunta a plataforma aunque el entorno esté bien', () => {
    const r = evaluateDatabaseSources({
      ...base,
      shellUrl: OK_URL,
      fileUrl: 'postgresql://u:p@localhost:5432/plataforma',
    });
    assert.equal(r.ok, false);
    assert.match(r.problems.join(' '), /\.env/);
  });

  it('rechaza hosts no locales, URLs inválidas y ausencia total', () => {
    assert.equal(
      evaluateDatabaseSources({
        ...base,
        fileUrl: 'postgresql://u:p@db.ejemplo.com:5432/plataforma_app',
      }).ok,
      false,
    );
    assert.equal(evaluateDatabaseSources({ ...base, fileUrl: 'no es una url' }).ok, false);
    assert.equal(evaluateDatabaseSources({ ...base }).ok, false);
  });

  it('avisa cuando difieren y nunca incluye contraseñas en los mensajes', () => {
    const r = evaluateDatabaseSources({
      ...base,
      shellUrl: 'postgresql://u:clave-secreta@localhost:5433/plataforma_app',
      fileUrl: 'postgresql://u:otra-clave@localhost:5432/plataforma_app',
    });
    assert.equal(r.ok, true);
    assert.equal(r.notes.length, 1);
    assert.ok(!JSON.stringify(r).replace(r.effectiveUrl, '').includes('clave-secreta'));
  });
});

describe('runChain', () => {
  it('detiene la cadena al primer FAIL y marca el resto como SKIP', async () => {
    const report = new Report();
    const calls = [];
    const step = (name, result) => ({
      name,
      fn: () => {
        calls.push(name);
        return result;
      },
    });
    const ok = await runChain(report, 'backup', [
      step('dump', { ok: true }),
      step('copia', { ok: false, detail: 'sin archivo' }),
      step('restaurar', { ok: true }),
      step('verificar', { ok: true }),
    ]);
    assert.equal(ok, false);
    assert.deepEqual(calls, ['dump', 'copia']);
    assert.deepEqual(
      report.items.map((i) => i.status),
      ['PASS', 'FAIL', 'SKIP', 'SKIP'],
    );
    assert.match(report.items[2].detail, /falló «copia»/);
  });

  it('un WARN no detiene la cadena y una excepción cuenta como FAIL', async () => {
    const report = new Report();
    const ok = await runChain(report, 'backup', [
      { name: 'a', fn: () => ({ status: 'WARN', detail: 'avisos' }) },
      { name: 'b', fn: () => ({ ok: true }) },
      {
        name: 'c',
        fn: () => {
          throw new Error('boom');
        },
      },
      { name: 'd', fn: () => ({ ok: true }) },
    ]);
    assert.equal(ok, false);
    assert.deepEqual(
      report.items.map((i) => i.status),
      ['WARN', 'PASS', 'FAIL', 'SKIP'],
    );
  });
});

describe('isSafeAdminSql (única SQL permitida sobre la base postgres)', () => {
  const own = 'plataforma_restore_20261213111256_a1b2c3';
  it('admite solo las sentencias construidas para bases propias', () => {
    for (const sql of [
      sqlCreateOwnedDb(own),
      sqlDropOwnedDb(own),
      sqlReadMarker(own),
      sqlMarkOwnedDb(own, '20261213111256_a1b2c3'),
      SQL_LIST_OWNED_DBS,
    ]) {
      assert.equal(isSafeAdminSql(sql), true, sql);
    }
  });

  it('bloquea cualquier otra sentencia, incluidas las que tocan plataforma o plataforma_app', () => {
    for (const sql of [
      'DROP DATABASE "plataforma"',
      'DROP DATABASE "plataforma_app"',
      'DROP DATABASE "plataforma_restore_20261213111256"',
      `DROP DATABASE "${own}"; DROP DATABASE "plataforma"`,
      `DROP DATABASE "${own}" WITH (FORCE)`,
      'select 1',
      'truncate audit_log',
    ]) {
      assert.equal(isSafeAdminSql(sql), false, sql);
    }
  });
});
