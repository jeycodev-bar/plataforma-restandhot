// Comprobaciones reutilizables del arnés de validación (puras: reciben URL base y un Report).
import { tryHttp } from './validate-lib.mjs';

const json = (res) => {
  try {
    return res.json();
  } catch {
    return undefined;
  }
};
const brief = (res) =>
  `HTTP ${res.status}${res.error ? ' ' + res.error : ''}\n${res.text.slice(0, 300)}`;
const verdict = (ok) => (ok ? 'PASS' : 'FAIL');

/** Criterios de una respuesta de error 500 correcta: problem+json y sin filtrar detalles internos. */
export function evaluateProblem500(res) {
  const body = json(res);
  const leaks = /ECONNREFUSED|password|plataforma|postgres|localhost:5432|stack/i.test(res.text);
  const ok =
    res.status === 500 &&
    String(res.headers['content-type'] ?? '').includes('application/problem+json') &&
    body?.status === 500 &&
    body?.code === 'INTERNAL' &&
    !leaks;
  return {
    ok,
    detail: brief(res) + (leaks ? '\n¡La respuesta parece filtrar detalles internos!' : ''),
  };
}

/** Lee la salida de `docker compose ps --format json` (líneas JSON o un arreglo) → { servicio: {state, health} }. */
export function parseComposeServices(output) {
  const text = output.trim();
  if (!text) return {};
  let entries;
  try {
    const parsed = JSON.parse(text);
    entries = Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    entries = text
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return undefined;
        }
      })
      .filter(Boolean);
  }
  return Object.fromEntries(
    entries.map((e) => [e.Service ?? e.Name, { state: e.State ?? '', health: e.Health ?? '' }]),
  );
}

/** Comprobaciones HTTP de la API en ejecución (local o contenedor). */
export async function checkApiHttp({ base, allowedOrigin, report, phase = 'api' }) {
  const live = await tryHttp(`${base}/api/v1/health/live`, {
    headers: { 'x-request-id': 'validacion-123' },
  });
  report.add(
    phase,
    'GET /health/live → 200 {status: ok}',
    verdict(live.status === 200 && json(live)?.status === 'ok'),
    brief(live),
  );
  report.add(
    phase,
    'x-request-id recibido se devuelve intacto',
    verdict(live.headers['x-request-id'] === 'validacion-123'),
    String(live.headers['x-request-id']),
  );
  const generated = await tryHttp(`${base}/api/v1/health/live`);
  report.add(
    phase,
    'x-request-id se genera si no viene',
    verdict(Boolean(generated.headers['x-request-id'])),
    String(generated.headers['x-request-id']),
  );
  const h = live.headers;
  const securityOk =
    h['x-content-type-options'] === 'nosniff' &&
    Boolean(h['content-security-policy']) &&
    !('x-powered-by' in h);
  report.add(
    phase,
    'cabeceras de seguridad (helmet; sin x-powered-by)',
    verdict(securityOk),
    Object.keys(h).sort().join(', '),
  );

  const ready = await tryHttp(`${base}/api/v1/health/ready`);
  report.add(
    phase,
    'GET /health/ready → 200 con la base real',
    verdict(ready.status === 200 && json(ready)?.status === 'ok'),
    brief(ready),
  );

  const blocked = await tryHttp(`${base}/api/v1/health/live`, {
    headers: { Origin: 'https://malicioso.example' },
  });
  report.add(
    phase,
    'CORS: origen no autorizado no recibe access-control-allow-origin',
    verdict(blocked.status === 200 && !blocked.headers['access-control-allow-origin']),
    String(blocked.headers['access-control-allow-origin']),
  );
  if (allowedOrigin) {
    const allowed = await tryHttp(`${base}/api/v1/health/live`, {
      headers: { Origin: allowedOrigin },
    });
    const ok =
      allowed.headers['access-control-allow-origin'] === allowedOrigin &&
      allowed.headers['access-control-allow-credentials'] === 'true';
    report.add(
      phase,
      'CORS: origen autorizado recibe origen y credentials',
      verdict(ok),
      JSON.stringify({
        origin: allowed.headers['access-control-allow-origin'],
        credentials: allowed.headers['access-control-allow-credentials'],
      }),
    );
  }

  const missing = await tryHttp(`${base}/api/v1/no-existe`);
  const body = json(missing);
  const missingOk =
    missing.status === 404 &&
    String(missing.headers['content-type'] ?? '').includes('application/problem+json') &&
    body?.code === 'NOT_FOUND' &&
    Boolean(body?.requestId);
  report.add(
    phase,
    'ruta desconocida → 404 problem+json con code y requestId',
    verdict(missingOk),
    brief(missing),
  );
}

/** Comprobaciones del servidor de desarrollo de una SPA (Vite) con proxy hacia la API. */
export async function checkWebDevServer({ base, report, phase = 'web' }) {
  const index = await tryHttp(`${base}/`);
  report.add(
    phase,
    'GET / → 200 con contenedor #root',
    verdict(index.status === 200 && /id="root"/.test(index.text)),
    brief(index),
  );
  const proxied = await tryHttp(`${base}/api/v1/health/live`);
  report.add(
    phase,
    'proxy /api → API (200 {status: ok})',
    verdict(proxied.status === 200 && json(proxied)?.status === 'ok'),
    brief(proxied),
  );
  for (const path of ['/src/main.tsx', '/src/App.tsx']) {
    const mod = await tryHttp(`${base}${path}`);
    report.add(phase, `Vite compila ${path} (200)`, verdict(mod.status === 200), brief(mod));
  }
}
