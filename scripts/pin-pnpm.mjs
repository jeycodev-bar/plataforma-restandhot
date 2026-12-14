// Fija "packageManager" en package.json con la versión de pnpm instalada en este equipo.
// Necesario para que Docker (corepack) y GitHub Actions (pnpm/action-setup) usen exactamente la misma versión.
// Uso (una sola vez): node scripts/pin-pnpm.mjs
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../package.json', import.meta.url);
const version = execSync('pnpm --version', { encoding: 'utf8' }).trim();
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error(`Versión de pnpm no reconocida: "${version}". No se modificó package.json.`);
  process.exit(1);
}

const pkg = JSON.parse(readFileSync(file, 'utf8'));
const wanted = `pnpm@${version}`;
if (pkg.packageManager === wanted) {
  console.log(`Sin cambios: packageManager ya es ${wanted}`);
  process.exit(0);
}

// Conserva el orden de claves: packageManager se inserta antes de "engines".
const next = {};
for (const [key, value] of Object.entries(pkg)) {
  if (key === 'engines') next.packageManager = wanted;
  if (key !== 'packageManager') next[key] = value;
}
if (!('packageManager' in next)) next.packageManager = wanted;
writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
console.log(`packageManager fijado a ${wanted}. Versiona este cambio.`);
