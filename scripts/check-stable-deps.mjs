// Falla si pnpm-lock.yaml contiene versiones pre-lanzamiento (dev, rc, beta, alpha, canary, next).
// Excepciones: scripts/stable-deps-allowlist.json, cada una con motivo (solo herramientas de desarrollo).
import { readFileSync } from 'node:fs';

const lock = readFileSync(new URL('../pnpm-lock.yaml', import.meta.url), 'utf8');
const { allow } = JSON.parse(
  readFileSync(new URL('./stable-deps-allowlist.json', import.meta.url), 'utf8'),
);

for (const entry of allow) {
  if (!entry.pattern || !entry.reason || entry.runtime !== false) {
    console.error('Entrada de allowlist inválida: requiere pattern, reason y runtime:false', entry);
    process.exit(1);
  }
}

const found = new Set(
  lock.match(/[\w@/.-]+@\d+\.\d+\.\d+-(?:dev|rc|beta|alpha|canary|next|nightly)[\w.-]*/g) ?? [],
);
const blocked = [...found].filter((name) => !allow.some((a) => name.startsWith(a.pattern)));

if (blocked.length) {
  console.error(
    'Versiones pre-lanzamiento sin excepción en pnpm-lock.yaml:\n' +
      blocked.map((f) => ' - ' + f).join('\n'),
  );
  console.error('\nIdentifica quién las trae con: pnpm why <paquete>');
  process.exit(1);
}
console.log(
  `OK: sin pre-lanzamientos no autorizados (${found.size - blocked.length} permitidos por allowlist)`,
);
