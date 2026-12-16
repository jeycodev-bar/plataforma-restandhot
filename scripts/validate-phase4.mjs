// Arnés de validación de la Fase 4: ejecuta en UNA sola pasada las comprobaciones de código, base de datos,
// API local, SPA, imagen Docker y respaldo/restauración, y escribe un informe en .validation/.
//
// Uso:  pnpm validate:phase4            (todo)
//       pnpm validate:phase4 --skip=docker,backup
//       pnpm validate:phase4 --only=static
// Opciones: --no-outage (omite detener/iniciar la BD), --cleanup (borra la BD de prueba de restauración).
// Fases: static, database, api (incluye la SPA y la caída de BD), docker, backup.
//
// Garantías: no ejecuta migrate reset/db push ni borra volúmenes. Solo opera sobre recursos propios, identificados
// por un identificador único de ejecución (RUN_ID): carpeta temporal nueva en backups/, archivos temporales únicos en
// el contenedor, contenedor e imagen con etiqueta del arnés y bases `plataforma_restore_<RUN_ID>` con marca de propiedad.
// Antes de cualquier prueba exige que la DATABASE_URL EFECTIVA (entorno y .env) apunte a `plataforma_app` en un host local;
// nunca ejecuta consultas sobre la base `plataforma`.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import {
  checkApiHttp,
  checkWebDevServer,
  evaluateProblem500,
  parseComposeServices,
} from './validate-checks.mjs';
import {
  evaluateDatabaseSources,
  isAllowedQueryDatabase,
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

const ROOT = resolve(import.meta.dirname, '..');
const OUT_DIR = join(ROOT, '.validation');
const ENV_FILE = join(ROOT, '.env');
const COMPOSE_FILE = 'infra/docker/docker-compose.yml';
const APP_DB = 'plataforma_app';
const LABEL_KEY = 'com.plataforma.validator';
const RUN_ID = makeRunId(new Date(), randomBytes(3).toString('hex'));
const PORTS = { api: 3000, web: 5173, container: 3011 };

// Archivos de esta entrega: se les aplica `prettier --write` (con la configuración del repo) antes de comprobar el formato.
const DELIVERY_FILES = [
  'README.md',
  'apps/api/package.json',
  'apps/api/src/main.ts',
  'apps/api/src/platform/config/load-dotenv.test.ts',
  'apps/api/src/platform/config/load-dotenv.ts',
  'apps/api/test/database.integration.test.ts',
  'apps/api/vitest.config.ts',
  'docs/decisions/028-arnes-de-validacion-y-pruebas-de-integracion.md',
  'docs/operations/first-run.md',
  'docs/operations/informe-entrega-2026-12-13.md',
  'docs/operations/validacion-infra.md',
  'eslint.config.mjs',
  'package.json',
  'scripts/pin-pnpm.mjs',
  'scripts/validate-checks.mjs',
  'scripts/validate-checks.test.mjs',
  'scripts/validate-lib.mjs',
  'scripts/validate-lib.test.mjs',
  'scripts/validate-phase4.mjs',
];

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const listOf = (name) =>
  (argv.find((a) => a.startsWith(`--${name}=`)) ?? '').split('=')[1]?.split(',').filter(Boolean) ??
  [];
const only = listOf('only');
const skip = listOf('skip');
const selected = (id) => (only.length > 0 ? only.includes(id) : true) && !skip.includes(id);

/** Ejecuta un comando y devuelve { ok, code, out }. Con una cadena (shell) o con archivo + argumentos. */
// Variables que se imponen a todo proceso hijo una vez validadas (DATABASE_URL efectiva).
const BASE_ENV = {};
const ownedDbs = new Set();

function run(command, args = [], { env = {}, timeoutMs = 600_000, shell = false } = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    env: { ...process.env, ...BASE_ENV, ...env },
    encoding: 'utf8',
    timeout: timeoutMs,
    shell,
    maxBuffer: 128 * 1024 * 1024,
    windowsHide: true,
  });
  const out = `${result.stdout ?? ''}${result.stderr ?? ''}${result.error ? String(result.error) : ''}`;
  const code = result.status ?? 1;
  return { ok: code === 0 && !result.error, code, out };
}
const sh = (commandLine, options) => run(commandLine, [], { ...options, shell: true });
const compose = (args, options) => run('docker', ['compose', '-f', COMPOSE_FILE, ...args], options);
/** Único punto de acceso a psql: solo plataforma_app, bases propias de esta ejecución o SQL administrativa autorizada. */
function psqlRaw(database, sql) {
  const allowed =
    isAllowedQueryDatabase(database, APP_DB, ownedDbs) ||
    (database === 'postgres' && isSafeAdminSql(sql));
  if (!allowed) throw new Error(`Operación bloqueada por seguridad: base "${database}"`);
  return compose([
    'exec',
    '-T',
    'db',
    'psql',
    '-U',
    'plataforma',
    '-d',
    database,
    '-tA',
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    sql,
  ]);
}
const psqlApp = (sql) => psqlRaw(APP_DB, sql);
const adminSql = (sql) => psqlRaw('postgres', sql);

function startBackground(commandLine, logName) {
  const logPath = join(OUT_DIR, logName);
  const fd = openSync(logPath, 'w');
  const child = spawn(commandLine, {
    cwd: ROOT,
    env: { ...process.env, ...BASE_ENV },
    shell: true,
    stdio: ['ignore', fd, fd],
    windowsHide: true,
    detached: process.platform !== 'win32',
  });
  return { child, logPath };
}

function stopBackground({ child }) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      /* ya terminó */
    }
  }
}

const readLog = (handle) =>
  existsSync(handle.logPath) ? readFileSync(handle.logPath, 'utf8') : '';

let report;
const PASS = 'PASS';
const FAIL = 'FAIL';

function step(phase, name, fn) {
  try {
    const { ok, detail = '', status } = fn();
    report.add(phase, name, status ?? (ok ? PASS : FAIL), detail);
  } catch (error) {
    report.add(phase, name, FAIL, `Excepción: ${String(error)}`);
  }
}

const cmdStep = (phase, name, commandLine, options) =>
  step(phase, name, () => {
    const r = sh(commandLine, options);
    return { ok: r.ok, detail: tail(r.out, r.ok ? 6 : 60) };
  });

// ---------------------------------------------------------------- preflight
async function preflight(ctx) {
  const P = 'preflight';
  const major = Number(process.versions.node.split('.')[0]);
  report.add(P, 'Node >= 24', major >= 24 ? PASS : FAIL, process.version);

  const pnpm = sh('pnpm --version');
  report.add(P, 'pnpm disponible', pnpm.ok ? PASS : FAIL, pnpm.out.trim());
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  if (!pkg.packageManager) {
    report.add(
      P,
      'packageManager fijado en package.json',
      FAIL,
      'Ejecuta una vez: node scripts/pin-pnpm.mjs (Docker y CI lo necesitan)',
    );
  } else {
    const same = pkg.packageManager === `pnpm@${pnpm.out.trim()}`;
    report.add(
      P,
      'packageManager fijado en package.json',
      same ? PASS : 'WARN',
      `${pkg.packageManager} (pnpm local: ${pnpm.out.trim()})`,
    );
  }

  const envExists = existsSync(ENV_FILE);
  report.add(
    P,
    '.env existe en la raíz',
    envExists ? PASS : FAIL,
    envExists ? '' : 'Copia .env.example a .env',
  );
  const dbCheck = evaluateDatabaseSources({
    shellUrl: process.env.DATABASE_URL,
    fileUrl: ctx.dotenv.DATABASE_URL,
    requiredDb: APP_DB,
  });
  report.add(
    P,
    `DATABASE_URL efectiva (entorno y .env) apunta a ${APP_DB} en un host local`,
    dbCheck.ok ? PASS : FAIL,
    [...dbCheck.problems, ...dbCheck.notes].join('\n') ||
      `fuente efectiva: ${dbCheck.effectiveSource}`,
  );
  if (dbCheck.ok) {
    // Prisma, la API y las pruebas reciben exactamente la URL validada.
    ctx.effectiveDbUrl = dbCheck.effectiveUrl;
    BASE_ENV.DATABASE_URL = dbCheck.effectiveUrl;
  }
  const missing = ['SESSION_SECRET', 'CORS_ORIGINS'].filter((key) => !ctx.dotenv[key]);
  report.add(
    P,
    '.env define SESSION_SECRET y CORS_ORIGINS',
    missing.length === 0 ? PASS : FAIL,
    missing.join(', '),
  );

  const docker = run('docker', ['version', '--format', '{{.Server.Version}}']);
  report.add(P, 'Docker daemon responde', docker.ok ? PASS : FAIL, tail(docker.out, 3));
  const services = parseComposeServices(compose(['ps', '--format', 'json']).out);
  for (const name of ['db', 'mailpit']) {
    const s = services[name];
    report.add(
      P,
      `servicio ${name} saludable`,
      s?.health === 'healthy' ? PASS : FAIL,
      JSON.stringify(s ?? 'no encontrado'),
    );
  }

  for (const [label, port] of Object.entries(PORTS)) {
    const free = await isPortFree(port);
    report.add(
      P,
      `puerto ${port} libre (${label})`,
      free ? PASS : FAIL,
      free ? '' : 'Detén el proceso que lo usa y reintenta',
    );
  }
  return report.failed.length === 0 && dbCheck.ok;
}

// ------------------------------------------------------------------- static
function staticPhase() {
  const S = 'static';
  cmdStep(S, 'prisma generate', 'pnpm --filter @plataforma/api exec prisma generate');
  cmdStep(S, 'deps:stable (sin pre-lanzamientos no autorizados)', 'pnpm deps:stable');
  cmdStep(S, 'contrast (WCAG AA de los tokens)', 'pnpm contrast');
  cmdStep(S, 'pruebas de los scripts de validación', 'pnpm test:scripts');
  const files = DELIVERY_FILES.filter((f) => existsSync(join(ROOT, f)));
  if (files.length > 0) {
    cmdStep(
      S,
      `prettier --write en ${files.length} archivos de esta entrega`,
      `pnpm exec prettier --write ${files.join(' ')}`,
    );
  }
  cmdStep(S, 'format (prettier --check)', 'pnpm format');
  cmdStep(S, 'lint (eslint)', 'pnpm lint');
  cmdStep(S, 'typecheck', 'pnpm typecheck');
  cmdStep(S, 'deps:check (límites entre módulos)', 'pnpm deps:check');
  cmdStep(S, 'build de todos los paquetes', 'pnpm build', { timeoutMs: 900_000 });
  cmdStep(S, 'test (unitarias + integración con PostgreSQL real)', 'pnpm test', {
    env: { RUN_DB_TESTS: 'true' },
  });
}

// ----------------------------------------------------------------- database
function databasePhase() {
  const D = 'database';
  step(D, 'prisma migrate status: esquema al día', () => {
    const r = sh('pnpm --filter @plataforma/api exec prisma migrate status');
    return { ok: r.ok && /up to date/i.test(r.out), detail: tail(r.out, 12) };
  });
  step(D, '3 migraciones terminadas y no revertidas', () => {
    const r = psqlApp(
      'select count(*) from _prisma_migrations where finished_at is not null and rolled_back_at is null',
    );
    return { ok: r.ok && r.out.trim() === '3', detail: r.out.trim() };
  });
}

// ----------------------------------------------------------------- api + web
async function apiAndWebPhase(ctx) {
  const A = 'api';
  const base = `http://localhost:${ctx.apiPort}`;
  const allowedOrigin = (ctx.dotenv.CORS_ORIGINS ?? '').split(',')[0]?.trim() || undefined;
  const api = startBackground('pnpm --filter @plataforma/api dev', 'api.log');
  try {
    const up = await waitFor(
      async () => (await tryHttp(`${base}/api/v1/health/live`)).status === 200,
      { timeoutMs: 90_000, intervalMs: 1000 },
    );
    report.add(
      A,
      'arranca con `pnpm --filter @plataforma/api dev` leyendo el .env de la raíz',
      up ? PASS : FAIL,
      up ? '' : tail(readLog(api), 40),
    );
    if (!up) return;

    await checkApiHttp({ base, allowedOrigin, report, phase: A });
    const log = readLog(api);
    report.add(
      A,
      'log de arranque sin errores de configuración',
      /Configuración inválida/.test(log) ? FAIL : PASS,
      tail(log, 8),
    );

    if (selected('api') && !flag('no-outage')) await outageTest(base);
    else report.add(A, 'caída y recuperación de la BD', 'SKIP', 'Omitido (--no-outage)');

    await webPhase();
  } finally {
    stopBackground(api);
  }
}

async function outageTest(base) {
  const A = 'api';
  const stopped = compose(['stop', 'db']);
  try {
    if (!stopped.ok) {
      report.add(A, 'detener la BD (docker compose stop db)', FAIL, tail(stopped.out, 10));
      return;
    }
    const res = await waitFor(
      async () => {
        const r = await tryHttp(`${base}/api/v1/health/ready`, { timeoutMs: 15_000 });
        return r.status === 500 ? r : false;
      },
      { timeoutMs: 60_000, intervalMs: 1000 },
    );
    const verdict = res
      ? evaluateProblem500(res)
      : { ok: false, detail: '/health/ready nunca devolvió 500' };
    report.add(
      A,
      'sin BD: /health/ready → 500 problem+json sin filtrar detalles',
      verdict.ok ? PASS : FAIL,
      verdict.detail,
    );
    const live = await tryHttp(`${base}/api/v1/health/live`);
    report.add(
      A,
      'sin BD: /health/live sigue respondiendo 200',
      live.status === 200 ? PASS : FAIL,
      `HTTP ${live.status}`,
    );
  } finally {
    compose(['start', 'db']);
    const healthy = await waitFor(
      () => parseComposeServices(compose(['ps', '--format', 'json']).out).db?.health === 'healthy',
      { timeoutMs: 120_000, intervalMs: 2000 },
    );
    report.add(A, 'BD restaurada (docker compose start db → healthy)', healthy ? PASS : FAIL);
    const recovered = await waitFor(
      async () => (await tryHttp(`${base}/api/v1/health/ready`)).status === 200,
      { timeoutMs: 90_000, intervalMs: 2000 },
    );
    report.add(
      A,
      'la API se recupera sola tras la caída de la BD (pool de conexiones)',
      recovered ? PASS : FAIL,
      recovered ? '' : 'ready no vuelve a 200: revisar reconexión del pool',
    );
  }
}

async function webPhase() {
  const W = 'web';
  const base = `http://localhost:${PORTS.web}`;
  const web = startBackground('pnpm --filter @plataforma/web-public dev', 'web.log');
  try {
    const up = await waitFor(async () => (await tryHttp(`${base}/`)).status === 200, {
      timeoutMs: 90_000,
      intervalMs: 1000,
    });
    report.add(
      W,
      'arranca `pnpm --filter @plataforma/web-public dev`',
      up ? PASS : FAIL,
      up ? '' : tail(readLog(web), 40),
    );
    if (up) await checkWebDevServer({ base, report, phase: W });
    const built = existsSync(join(ROOT, 'apps', 'web-public', 'dist', 'index.html'));
    report.add(
      W,
      'build de producción generó apps/web-public/dist/index.html',
      built ? PASS : FAIL,
    );
    report.add(
      W,
      'render visual «API: ok» y cambio de tema',
      'WARN',
      'No automatizable sin navegador: verificar a mano en http://localhost:5173 (o Playwright en la Fase 5).',
    );
  } finally {
    stopBackground(web);
  }
}

// ------------------------------------------------------------------- docker
/** Elimina el contenedor solo si lleva la etiqueta de ESTA ejecución; si no, no lo toca. */
function removeOwnContainer(name) {
  const label = run('docker', [
    'inspect',
    '--format',
    `{{index .Config.Labels "${LABEL_KEY}"}}`,
    name,
  ]);
  if (!label.ok) return; // no existe
  if (label.out.trim() === RUN_ID) {
    const r = run('docker', ['rm', '-f', name]);
    report.add(
      'docker',
      `contenedor de prueba ${name} eliminado`,
      r.ok ? PASS : 'WARN',
      tail(r.out, 4),
    );
  } else {
    report.add(
      'docker',
      `contenedor ${name} conservado`,
      'WARN',
      'No lleva la etiqueta de esta ejecución: no se elimina.',
    );
  }
}

async function dockerPhase(ctx) {
  const K = 'docker';
  const image = `plataforma-api:validate-${RUN_ID}`;
  const container = `plataforma-api-validate-${RUN_ID}`;

  const previous = run('docker', [
    'ps',
    '-a',
    '--filter',
    `label=${LABEL_KEY}`,
    '--format',
    '{{.Names}}',
  ]);
  const others = previous.out
    .split(/\r?\n/)
    .map((n) => n.trim())
    .filter((n) => n !== '' && n !== container);
  if (others.length > 0) {
    report.add(
      K,
      'contenedores de ejecuciones anteriores del arnés',
      'WARN',
      `${others.join(', ')}\nNo se eliminan automáticamente: revísalos y bórralos a mano.`,
    );
  }

  const build = run(
    'docker',
    [
      'build',
      '--label',
      `${LABEL_KEY}=${RUN_ID}`,
      '-f',
      'infra/docker/api.Dockerfile',
      '-t',
      image,
      '.',
    ],
    { timeoutMs: 1_500_000 },
  );
  writeFileSync(join(OUT_DIR, `docker-build-${RUN_ID}.log`), redact(build.out, ctx.secrets));
  report.add(
    K,
    `docker build de la imagen ${image}`,
    build.ok ? PASS : FAIL,
    tail(build.out, build.ok ? 4 : 60),
  );
  if (!build.ok) return;

  try {
    const id = run('docker', ['run', '--rm', '--entrypoint', 'id', image]);
    const uid = /uid=(\d+)/.exec(id.out)?.[1];
    report.add(
      K,
      'la imagen corre como usuario no root',
      uid !== undefined && uid !== '0' ? PASS : FAIL,
      id.out.trim(),
    );

    const visx = run('docker', [
      'run',
      '--rm',
      '--entrypoint',
      'node',
      image,
      '--input-type=module',
      '-e',
      `
        try {
          import.meta.resolve('@visx/vendor');
          console.error('@visx/vendor es resoluble desde el runtime');
          process.exitCode = 1;
        } catch (error) {
          if (error.code !== 'ERR_MODULE_NOT_FOUND') {
            console.error(error);
            process.exitCode = 2;
          } else {
            console.log('@visx/vendor no es resoluble desde el runtime');
          }
        }
      `,
    ]);
    report.add(
      K,
      '@visx/vendor no es resoluble desde el runtime de producción',
      visx.ok ? PASS : FAIL,
      visx.out.trim(),
    );

    const envFiles = run('docker', [
      'run',
      '--rm',
      '--entrypoint',
      'sh',
      image,
      '-c',
      "find /app -maxdepth 2 -name '.env*' 2>/dev/null | head -3",
    ]);
    report.add(
      K,
      'la imagen NO contiene archivos .env',
      envFiles.ok && envFiles.out.trim() === '' ? PASS : FAIL,
      envFiles.out.trim(),
    );
    const size = run('docker', ['image', 'inspect', '--format', '{{.Size}}', image]);
    report.add(
      K,
      'tamaño de la imagen (informativo)',
      PASS,
      `${Math.round(Number(size.out.trim()) / 1024 / 1024)} MB`,
    );

    const dbUrl = new URL(ctx.effectiveDbUrl);
    dbUrl.hostname = 'host.docker.internal';
    const secret = randomBytes(48).toString('base64');
    const started = run('docker', [
      'run',
      '-d',
      '--name',
      container,
      '--label',
      `${LABEL_KEY}=${RUN_ID}`,
      '--add-host=host.docker.internal:host-gateway',
      '-p',
      `${PORTS.container}:3000`,
      '-e',
      'NODE_ENV=production',
      '-e',
      'PORT=3000',
      '-e',
      'CORS_ORIGINS=http://localhost:5173',
      '-e',
      `SESSION_SECRET=${secret}`,
      '-e',
      `DATABASE_URL=${dbUrl.toString()}`,
      image,
    ]);
    report.add(
      K,
      'el contenedor arranca (docker run)',
      started.ok ? PASS : FAIL,
      tail(started.out, 6),
    );
    if (!started.ok) return;

    const healthy = await waitFor(
      () =>
        run('docker', ['inspect', '--format', '{{.State.Health.Status}}', container]).out.trim() ===
        'healthy',
      { timeoutMs: 150_000, intervalMs: 3000 },
    );
    report.add(
      K,
      'HEALTHCHECK del contenedor en healthy',
      healthy ? PASS : FAIL,
      healthy ? '' : tail(run('docker', ['logs', '--tail', '40', container]).out, 40),
    );
    if (healthy) {
      await checkApiHttp({
        base: `http://localhost:${PORTS.container}`,
        allowedOrigin: 'http://localhost:5173',
        report,
        phase: K,
      });
      const logs = run('docker', ['logs', container]).out;
      report.add(
        K,
        'logs del contenedor: arranque correcto',
        /API escuchando/.test(logs) && !/Configuración inválida/.test(logs) ? PASS : FAIL,
        tail(logs, 8),
      );
    }
  } finally {
    removeOwnContainer(container);
    if (flag('cleanup')) {
      const label = run('docker', [
        'image',
        'inspect',
        '--format',
        `{{index .Config.Labels "${LABEL_KEY}"}}`,
        image,
      ]);
      if (label.ok && label.out.trim() === RUN_ID) {
        const rmi = run('docker', ['rmi', image]);
        report.add(
          K,
          `imagen ${image} eliminada (--cleanup)`,
          rmi.ok ? PASS : 'WARN',
          tail(rmi.out, 4),
        );
      }
    } else {
      report.add(
        K,
        `imagen ${image} conservada`,
        'WARN',
        'Usa --cleanup para eliminarla (solo se elimina si lleva la etiqueta de esta ejecución).',
      );
    }
  }
}

// ------------------------------------------------------------------- backup
/** Elimina una base temporal propia. Las de ejecuciones anteriores solo se eliminan si llevan la marca del arnés. */
function dropOwnDatabase(name, { thisRun }) {
  const label = `limpieza: eliminar ${name}`;
  if (!thisRun) {
    const marker = adminSql(sqlReadMarker(name));
    if (!marker.ok || !markerBelongsToValidator(marker.out)) {
      report.add('backup', label, 'WARN', 'Sin marca del arnés: no se elimina.');
      return;
    }
  } else if (!ownedDbs.has(name)) {
    return; // nunca se creó en esta ejecución
  }
  const drop = adminSql(sqlDropOwnedDb(name));
  report.add('backup', label, drop.ok ? PASS : 'WARN', tail(drop.out, 5));
  if (drop.ok) ownedDbs.delete(name);
}

async function backupPhase() {
  const B = 'backup';
  const restoreDb = `plataforma_restore_${RUN_ID}`;
  const dumpInContainer = `/tmp/plataforma-validate-${RUN_ID}.dump`;
  const restoreInContainer = `/tmp/plataforma-validate-${RUN_ID}-restore.dump`;
  const backupsDir = join(ROOT, 'backups');
  let localDir;
  let staleDbs = [];
  try {
    mkdirSync(backupsDir, { recursive: true });
    localDir = mkdtempSync(join(backupsDir, 'validate-')); // carpeta nueva: nunca reutiliza ni pisa archivos existentes
    const localDump = join(localDir, 'plataforma_app.dump');

    const listed = adminSql(SQL_LIST_OWNED_DBS);
    staleDbs = listed.ok
      ? listed.out
          .split(/\r?\n/)
          .map((n) => n.trim())
          .filter(Boolean)
      : [];
    if (staleDbs.length > 0 && !flag('cleanup')) {
      report.add(
        B,
        'bases de restauración de ejecuciones anteriores del arnés',
        'WARN',
        `${staleDbs.join(', ')}\nUsa --cleanup para eliminarlas (solo las que llevan la marca del arnés).`,
      );
    }

    const verify = (name, sql, expected) => ({
      name,
      fn: () => {
        const r = psqlRaw(restoreDb, sql);
        return {
          ok: r.ok && r.out.trim() === expected,
          detail: `esperado ${expected}, obtenido ${r.out.trim()}`,
        };
      },
    });

    await runChain(report, B, [
      {
        name: 'rutas temporales nuevas: no existe nada previo en el contenedor',
        fn: () => {
          const r = compose([
            'exec',
            '-T',
            'db',
            'sh',
            '-c',
            `test ! -e ${dumpInContainer} && test ! -e ${restoreInContainer}`,
          ]);
          return {
            ok: r.ok,
            detail: r.ok ? '' : 'Ya existe un archivo con ese nombre; no se sobrescribe.',
          };
        },
      },
      {
        name: `pg_dump -Fc de ${APP_DB} a un archivo nuevo y no vacío`,
        fn: () => {
          const r = compose([
            'exec',
            '-T',
            'db',
            'sh',
            '-c',
            `pg_dump -U plataforma -Fc ${APP_DB} > ${dumpInContainer} && test -s ${dumpInContainer}`,
          ]);
          return { ok: r.ok, detail: tail(r.out, 10) };
        },
      },
      {
        name: 'copia del respaldo a una carpeta nueva del host (no vacío)',
        fn: () => {
          const r = compose(['cp', `db:${dumpInContainer}`, localDump]);
          const size = existsSync(localDump) ? statSync(localDump).size : 0;
          return { ok: r.ok && size > 0, detail: `${size} bytes\n${tail(r.out, 6)}` };
        },
      },
      {
        name: `crear y marcar la base propia ${restoreDb}`,
        fn: () => {
          const created = adminSql(sqlCreateOwnedDb(restoreDb));
          if (!created.ok) return { ok: false, detail: tail(created.out, 8) };
          ownedDbs.add(restoreDb);
          const marked = adminSql(sqlMarkOwnedDb(restoreDb, RUN_ID));
          return { ok: marked.ok, detail: tail(marked.out, 8) };
        },
      },
      {
        name: 'copiar el respaldo al contenedor',
        fn: () => {
          const r = compose(['cp', localDump, `db:${restoreInContainer}`]);
          return { ok: r.ok, detail: tail(r.out, 8) };
        },
      },
      {
        name: 'pg_restore en la base propia',
        fn: () => {
          const r = compose([
            'exec',
            '-T',
            'db',
            'pg_restore',
            '-U',
            'plataforma',
            '-d',
            restoreDb,
            '--no-owner',
            restoreInContainer,
          ]);
          return {
            ok: true,
            status: r.ok ? PASS : 'WARN',
            detail: r.ok
              ? ''
              : `pg_restore terminó con código ${String(r.code)} (avisos); se verifica el contenido restaurado.\n${tail(r.out, 15)}`,
          };
        },
      },
      verify('migraciones restauradas (3)', 'select count(*) from _prisma_migrations', '3'),
      verify(
        'tablas restauradas (10: 8 del modelo + _prisma_migrations + spatial_ref_sys)',
        "select count(*) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'",
        '10',
      ),
      verify(
        'triggers de audit_log restaurados (2)',
        "select count(*) from pg_trigger where tgrelid = 'public.audit_log'::regclass and not tgisinternal",
        '2',
      ),
      verify(
        'extensión postgis presente en la base restaurada',
        "select count(*) from pg_extension where extname = 'postgis'",
        '1',
      ),
    ]);
  } catch (error) {
    report.add(B, 'preparación del respaldo', FAIL, `Excepción: ${String(error)}`);
  } finally {
    // Solo archivos con nombres únicos de ESTA ejecución.
    compose(['exec', '-T', 'db', 'rm', '-f', dumpInContainer, restoreInContainer]);
    if (localDir && localDir.startsWith(join(backupsDir, 'validate-')))
      rmSync(localDir, { recursive: true, force: true });
    if (flag('cleanup')) {
      dropOwnDatabase(restoreDb, { thisRun: true });
      for (const stale of staleDbs) dropOwnDatabase(stale, { thisRun: false });
    } else if (ownedDbs.has(restoreDb)) {
      report.add(
        B,
        'base de prueba conservada',
        'WARN',
        `Base ${restoreDb} (solo de prueba, con marca del arnés). Elimínala con --cleanup en la próxima ejecución.`,
      );
    }
    report.add(
      B,
      'respaldo sin cifrar (solo pruebas locales)',
      'WARN',
      'scripts/backup-db.sh cifra con AES-256; requiere bash (WSL/Git Bash).',
    );
  }
}

// --------------------------------------------------------------------- main
async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const dotenv = existsSync(ENV_FILE) ? parseDotenv(readFileSync(ENV_FILE, 'utf8')) : {};
  const secrets = sensitiveValues(dotenv);
  report = new Report({ redactor: (text) => redact(text, secrets) });
  const ctx = { dotenv, secrets, apiPort: Number(dotenv.PORT ?? PORTS.api) };
  const started = Date.now();

  const phases = [
    ['static', () => staticPhase()],
    ['database', () => databasePhase()],
    ['api', () => apiAndWebPhase(ctx)],
    ['docker', () => dockerPhase(ctx)],
    ['backup', () => backupPhase()],
  ];
  const ready = await preflight(ctx);
  for (const [id, fn] of phases) {
    if (!selected(id)) {
      report.add(id, 'fase omitida', 'SKIP', 'Por --only/--skip');
    } else if (!ready) {
      report.add(id, 'fase no ejecutada', 'SKIP', 'La verificación previa (preflight) falló');
    } else {
      try {
        await fn();
      } catch (error) {
        report.add(id, 'excepción no controlada', FAIL, String(error));
      }
    }
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = join(OUT_DIR, `report-${stamp}.md`);
  const meta = {
    Fecha: new Date().toISOString(),
    Node: process.version,
    Plataforma: process.platform,
    'Duración (s)': String(Math.round((Date.now() - started) / 1000)),
    Ejecución: RUN_ID,
    Argumentos: argv.join(' ') || '(ninguno)',
  };
  writeFileSync(file, report.toMarkdown(meta));
  for (const item of report.items) console.log(`[${item.status}] ${item.phase}: ${item.name}`);
  console.log(
    `\nPASS ${report.count('PASS')} · FAIL ${report.count('FAIL')} · WARN ${report.count('WARN')} · SKIP ${report.count('SKIP')}`,
  );
  console.log(`Informe: ${file}`);
  process.exit(report.failed.length === 0 ? 0 : 1);
}

await main();
