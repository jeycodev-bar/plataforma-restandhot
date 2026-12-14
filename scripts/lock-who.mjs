// Explica quién requiere un paquete según pnpm-lock.yaml (útil cuando `pnpm why` no devuelve nada,
// p. ej. dependencias opcionales/peer no instaladas). Uso: node scripts/lock-who.mjs "@visx/curve"
import { readFileSync } from 'node:fs';

const target = process.argv[2];
if (!target) {
  console.error('Uso: node scripts/lock-who.mjs <paquete>');
  process.exit(2);
}
const lines = readFileSync(new URL('../pnpm-lock.yaml', import.meta.url), 'utf8').split('\n');
const unq = (s) => s.trim().replace(/^'|'$/g, '').replace(/^"|"$/g, '');

let section = '';
let owner = '';
let sub = '';
let lastName = '';
const requiredBy = new Map(); // "nombre@versión" -> Set<dueño>

const add = (name, version, who, kind) => {
  const id = `${name}@${version}`;
  if (!requiredBy.has(id)) requiredBy.set(id, new Set());
  requiredBy.get(id).add(`${who} [${kind}]`);
};

for (const raw of lines) {
  if (!raw.trim() || raw.trim().startsWith('#')) continue;
  const indent = raw.length - raw.trimStart().length;
  const text = raw.trim();
  if (indent === 0) {
    section = text.replace(':', '');
    owner = sub = lastName = '';
    continue;
  }
  if (indent === 2) {
    owner = unq(text.replace(/:$/, ''));
    sub = '';
    continue;
  }
  if (indent === 4 && text.endsWith(':')) {
    sub = text.slice(0, -1);
    continue;
  }
  if (section === 'importers') {
    if (indent === 6 && text.endsWith(':')) lastName = unq(text.slice(0, -1));
    if (indent === 8 && text.startsWith('version:'))
      add(lastName, unq(text.slice(8)), `WORKSPACE ${owner}`, sub);
  } else if (section === 'snapshots' && indent === 6 && text.includes(': ')) {
    const [name, ...rest] = text.split(': ');
    add(unq(name), unq(rest.join(': ')), owner, sub);
  }
}

const ids = [...requiredBy.keys()].filter((id) => id.startsWith(`${target}@`));
if (!ids.length) {
  console.log(
    `"${target}" no es requerido por ningún paquete del lockfile (¿solo aparece como entrada huérfana?).`,
  );
  process.exit(0);
}
const chain = (id, seen = new Set(), depth = 0) => {
  if (depth > 12 || seen.has(id)) return;
  seen.add(id);
  for (const who of requiredBy.get(id) ?? []) {
    console.log(`${'  '.repeat(depth)}${id}  <-  ${who}`);
    const ownerId = who.replace(/ \[.*\]$/, '');
    if (!ownerId.startsWith('WORKSPACE'))
      chain(ownerId.replace(/\(.*$/, '') === ownerId ? ownerId : ownerId, seen, depth + 1);
  }
};
for (const id of ids) chain(id);
