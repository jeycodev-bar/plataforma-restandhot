import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';
import {
  checkApiHttp,
  checkWebDevServer,
  evaluateProblem500,
  parseComposeServices,
} from './validate-checks.mjs';
import { Report } from './validate-lib.mjs';

const ALLOWED = 'http://localhost:5173';

/** API simulada que cumple el contrato: helmet, request-id, CORS por lista blanca y problem+json. */
function fakeApi({ broken = false } = {}) {
  return createServer((req, res) => {
    const origin = req.headers.origin;
    res.setHeader('x-request-id', req.headers['x-request-id'] ?? 'generado-1');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('content-security-policy', "default-src 'self'");
    if (broken) res.setHeader('x-powered-by', 'Express');
    if (origin === ALLOWED) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('access-control-allow-credentials', 'true');
    }
    if (req.url?.startsWith('/api/v1/health/')) {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ status: 'ok' }));
    }
    res.statusCode = 404;
    res.setHeader('content-type', 'application/problem+json');
    res.end(JSON.stringify({ status: 404, code: 'NOT_FOUND', requestId: 'r-1' }));
  });
}

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

describe('checkApiHttp', () => {
  let good, bad, goodBase, badBase;
  before(async () => {
    good = fakeApi();
    bad = fakeApi({ broken: true });
    goodBase = await listen(good);
    badBase = await listen(bad);
  });
  after(() => {
    for (const server of [good, bad]) {
      server.closeAllConnections();
      server.close();
    }
  });

  it('aprueba una API que cumple el contrato', async () => {
    const report = new Report();
    await checkApiHttp({ base: goodBase, allowedOrigin: ALLOWED, report });
    assert.deepEqual(
      report.failed.map((i) => i.name),
      [],
    );
    assert.equal(report.count('PASS'), 8);
  });

  it('detecta x-powered-by expuesto', async () => {
    const report = new Report();
    await checkApiHttp({ base: badBase, allowedOrigin: ALLOWED, report });
    assert.deepEqual(
      report.failed.map((i) => i.name),
      ['cabeceras de seguridad (helmet; sin x-powered-by)'],
    );
  });

  it('marca FAIL todo si no hay servidor', async () => {
    const report = new Report();
    await checkApiHttp({ base: 'http://127.0.0.1:1', allowedOrigin: ALLOWED, report });
    assert.equal(report.count('PASS'), 0);
    assert.equal(report.failed.length, 8);
  });
});

describe('evaluateProblem500', () => {
  const make = (status, text, type = 'application/problem+json') => ({
    status,
    headers: { 'content-type': type },
    text,
    json: () => JSON.parse(text),
  });

  it('acepta un 500 problem+json sin detalles internos', () => {
    const body = JSON.stringify({ status: 500, code: 'INTERNAL', title: 'Error interno' });
    assert.equal(evaluateProblem500(make(500, body)).ok, true);
  });

  it('rechaza si filtra detalles de la base o no es problem+json', () => {
    const leak = JSON.stringify({
      status: 500,
      code: 'INTERNAL',
      title: 'ECONNREFUSED 127.0.0.1:5432',
    });
    assert.equal(evaluateProblem500(make(500, leak)).ok, false);
    assert.equal(evaluateProblem500(make(500, '{}', 'application/json')).ok, false);
    assert.equal(evaluateProblem500(make(200, '{}')).ok, false);
  });
});

describe('parseComposeServices', () => {
  it('lee líneas JSON y arreglos', () => {
    const line = (service, health) =>
      JSON.stringify({ Service: service, State: 'running', Health: health });
    const lines = `${line('db', 'healthy')}\n${line('mailpit', 'healthy')}\n`;
    assert.deepEqual(parseComposeServices(lines), {
      db: { state: 'running', health: 'healthy' },
      mailpit: { state: 'running', health: 'healthy' },
    });
    assert.equal(parseComposeServices(`[${line('db', 'starting')}]`).db.health, 'starting');
    assert.deepEqual(parseComposeServices(''), {});
  });
});

describe('checkWebDevServer', () => {
  it('aprueba un servidor con #root, proxy y módulos compilados', async () => {
    const server = createServer((req, res) => {
      if (req.url === '/') return res.end('<div id="root"></div>');
      if (req.url === '/api/v1/health/live') return res.end(JSON.stringify({ status: 'ok' }));
      res.end('export {}');
    });
    const base = await listen(server);
    const report = new Report();
    await checkWebDevServer({ base, report });
    server.closeAllConnections();
    server.close();
    assert.deepEqual(report.failed, []);
    assert.equal(report.count('PASS'), 4);
  });
});
