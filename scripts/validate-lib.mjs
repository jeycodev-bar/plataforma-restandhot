// Utilidades del arnés de validación (scripts/validate-phase4.mjs). Sin dependencias externas.
import { request } from 'node:http';
import { createServer } from 'node:net';
import { parseEnv } from 'node:util';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Oculta secretos conocidos, URLs de conexión y asignaciones tipo password=... en un texto. */
export function redact(text, secrets = []) {
  let out = String(text);
  for (const secret of secrets) {
    if (secret && secret.length >= 6) out = out.split(secret).join('***');
  }
  out = out.replace(/postgres(?:ql)?:\/\/[^\s'"`]+/g, 'postgresql://***');
  out = out.replace(/((?:password|passphrase|secret)[a-z_]*\s*[=:]\s*)\S+/gi, '$1***');
  return out;
}

export function parseDotenv(content) {
  return parseEnv(content);
}

/** Valores de variables que parecen secretos (para redactarlos en informes y logs). */
export function sensitiveValues(envMap) {
  return Object.entries(envMap)
    .filter(([key]) => /SECRET|PASSWORD|PASSPHRASE|KEY|URL/i.test(key))
    .map(([, value]) => value)
    .filter(Boolean);
}

export function databaseNameFromUrl(url) {
  return new URL(url).pathname.replace(/^\//, '');
}

export function tail(text, lines = 25) {
  return String(text).trimEnd().split(/\r?\n/).slice(-lines).join('\n');
}

/** Petición HTTP con control total de cabeceras (incluida Origin). Resuelve aunque el estado sea 4xx/5xx. */
export function httpRequest(url, { method = 'GET', headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = request(url, { method, headers, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          text,
          json: () => JSON.parse(text),
        });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

/** Como httpRequest pero nunca rechaza: ante error de red devuelve status 0. */
export async function tryHttp(url, options) {
  try {
    return await httpRequest(url, options);
  } catch (error) {
    return { status: 0, headers: {}, text: '', error: String(error), json: () => undefined };
  }
}

/** Repite fn hasta que devuelva un valor verdadero o venza el plazo. Devuelve el valor o false. */
export async function waitFor(fn, { timeoutMs = 30000, intervalMs = 500 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {
      /* se reintenta */
    }
    await sleep(intervalMs);
  }
  return false;
}

export function isPortFree(port) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '127.0.0.1');
  });
}

/** Acumula resultados PASS / FAIL / WARN / SKIP y genera el informe en Markdown. */
export class Report {
  constructor({ redactor = (text) => text } = {}) {
    this.redactor = redactor;
    this.items = [];
  }

  add(phase, name, status, detail = '') {
    this.items.push({ phase, name, status, detail: this.redactor(String(detail)) });
    return status;
  }

  count(status) {
    return this.items.filter((item) => item.status === status).length;
  }

  get failed() {
    return this.items.filter((item) => item.status === 'FAIL');
  }

  toMarkdown(meta = {}) {
    const lines = ['# Informe de validación de la Fase 4', ''];
    for (const [key, value] of Object.entries(meta)) lines.push(`- **${key}:** ${value}`);
    lines.push('', '## Resumen', '', '| Estado | Cantidad |', '|---|---|');
    for (const status of ['PASS', 'FAIL', 'WARN', 'SKIP']) {
      lines.push(`| ${status} | ${this.count(status)} |`);
    }
    lines.push('', '## Resultados', '', '| Fase | Comprobación | Estado |', '|---|---|---|');
    for (const item of this.items) lines.push(`| ${item.phase} | ${item.name} | ${item.status} |`);
    const withDetail = this.items.filter((item) => item.detail.trim() !== '');
    if (withDetail.length > 0) lines.push('', '## Detalles', '');
    for (const item of withDetail) {
      lines.push(`### [${item.status}] ${item.phase}: ${item.name}`, '', '```text');
      lines.push(item.detail.trimEnd(), '```', '');
    }
    return lines.join('\n') + '\n';
  }
}

// ---------------------------------------------------------------------------------------------
// Seguridad del arnés: identificadores de ejecución, propiedad de bases temporales y fuentes de DATABASE_URL.
// ---------------------------------------------------------------------------------------------

/** Identificador único por ejecución: AAAAMMDDHHMMSS_xxxxxx (hora UTC + 3 bytes aleatorios en hex). */
export function makeRunId(date = new Date(), randomHex = '') {
  const stamp = date.toISOString().replace(/\D/g, '').slice(0, 14);
  return `${stamp}_${randomHex}`;
}

export const RESTORE_DB_PATTERN = /^plataforma_restore_\d{14}_[0-9a-f]{6}$/;
export const VALIDATOR_MARKER_PREFIX = 'plataforma-validator:';

export const isOwnedRestoreDbName = (name) => RESTORE_DB_PATTERN.test(name);

function assertOwnedName(name) {
  if (!isOwnedRestoreDbName(name)) {
    throw new Error(`Nombre de base no permitido para operaciones administrativas: ${name}`);
  }
  return name;
}

/** Sentencias administrativas: SOLO se pueden construir para bases cuyo nombre sigue el patrón del arnés. */
export const sqlCreateOwnedDb = (name) => `CREATE DATABASE "${assertOwnedName(name)}"`;
export const sqlMarkOwnedDb = (name, runId) =>
  `COMMENT ON DATABASE "${assertOwnedName(name)}" IS '${VALIDATOR_MARKER_PREFIX}${runId}'`;
export const sqlDropOwnedDb = (name) => `DROP DATABASE "${assertOwnedName(name)}"`;
export const sqlReadMarker = (name) =>
  `select shobj_description(oid, 'pg_database') from pg_database where datname = '${assertOwnedName(name)}'`;
export const SQL_LIST_OWNED_DBS =
  "select datname from pg_database where datname ~ '^plataforma_restore_[0-9]{14}_[0-9a-f]{6}$' " +
  `and shobj_description(oid, 'pg_database') like '${VALIDATOR_MARKER_PREFIX}%' order by 1`;

/** Una base propia es eliminable solo si su marca de propiedad existe y pertenece al arnés. */
export const markerBelongsToValidator = (marker) =>
  String(marker).trim().startsWith(VALIDATOR_MARKER_PREFIX);

/** Bases sobre las que el arnés puede ejecutar consultas: la de la aplicación o una propia de este run. */
export function isAllowedQueryDatabase(name, appDb, ownedByThisRun = new Set()) {
  return name === appDb || (isOwnedRestoreDbName(name) && ownedByThisRun.has(name));
}

/**
 * Verifica TODAS las fuentes de DATABASE_URL (variable de entorno y .env). La efectiva es la del entorno si existe,
 * porque ni Prisma ni la API pisan variables ya definidas. Cualquier fuente que apunte a otra base o a un host no local
 * invalida la ejecución. Nunca incluye URLs ni contraseñas en los mensajes.
 */
export function evaluateDatabaseSources({
  shellUrl,
  fileUrl,
  requiredDb,
  localHosts = ['localhost', '127.0.0.1', '::1', '[::1]'],
}) {
  const problems = [];
  const notes = [];
  const parse = (label, value) => {
    if (!value) return undefined;
    try {
      const url = new URL(value);
      return {
        label,
        host: url.hostname,
        port: url.port || '5432',
        database: url.pathname.replace(/^\//, ''),
        user: decodeURIComponent(url.username),
      };
    } catch {
      problems.push(`${label}: DATABASE_URL no es una URL válida`);
      return undefined;
    }
  };
  const shell = parse('variable de entorno', shellUrl);
  const file = parse('.env', fileUrl);
  if (!shellUrl && !fileUrl)
    problems.push('DATABASE_URL no está definida ni en el entorno ni en .env');
  for (const source of [shell, file]) {
    if (!source) continue;
    if (source.database !== requiredDb) {
      problems.push(`${source.label}: la base es "${source.database}" y debe ser "${requiredDb}"`);
    }
    if (!localHosts.includes(source.host))
      problems.push(`${source.label}: el host "${source.host}" no es local`);
  }
  if (
    shell &&
    file &&
    ['host', 'port', 'database', 'user'].some((key) => shell[key] !== file[key])
  ) {
    notes.push(
      'La variable de entorno difiere del .env; prevalece la variable de entorno (la usan Prisma y la API).',
    );
  }
  return {
    ok: problems.length === 0,
    problems,
    notes,
    effectiveUrl: shellUrl || fileUrl,
    effectiveSource: shellUrl ? 'variable de entorno' : '.env',
  };
}

/**
 * Ejecuta pasos dependientes en orden. Al primer FAIL detiene la cadena y registra el resto como SKIP.
 * Un WARN no detiene la cadena. Devuelve true si no hubo FAIL.
 */
export async function runChain(report, phase, steps) {
  let halted = null;
  for (const { name, fn } of steps) {
    if (halted !== null) {
      report.add(phase, name, 'SKIP', `No se ejecuta: falló «${halted}»`);
      continue;
    }
    let result;
    try {
      result = await fn();
    } catch (error) {
      result = { ok: false, detail: `Excepción: ${String(error)}` };
    }
    const status = result.status ?? (result.ok ? 'PASS' : 'FAIL');
    report.add(phase, name, status, result.detail ?? '');
    if (status === 'FAIL') halted = name;
  }
  return halted === null;
}

const OWNED = 'plataforma_restore_[0-9]{14}_[0-9a-f]{6}';
const SAFE_ADMIN_SQL = [
  new RegExp(`^(CREATE|DROP) DATABASE "${OWNED}"$`),
  new RegExp(
    `^COMMENT ON DATABASE "${OWNED}" IS '${VALIDATOR_MARKER_PREFIX}[0-9]{14}_[0-9a-f]{6}'$`,
  ),
  new RegExp(
    `^select shobj_description\\(oid, 'pg_database'\\) from pg_database where datname = '${OWNED}'$`,
  ),
];

/** Única SQL administrativa admitida sobre la base `postgres`: las sentencias de este módulo para bases propias. */
export function isSafeAdminSql(sql) {
  return sql === SQL_LIST_OWNED_DBS || SAFE_ADMIN_SQL.some((pattern) => pattern.test(sql));
}
