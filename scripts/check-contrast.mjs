// Verifica WCAG 2.2 AA sobre los tokens (packages/ui/src/tokens.css). Falla el build si algún par no cumple.
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../packages/ui/src/tokens.css', import.meta.url), 'utf8');
const block = (sel) => {
  const m = css.match(new RegExp(`${sel}\\s*\\{([^}]*)\\}`));
  return Object.fromEntries(
    [...(m?.[1] ?? '').matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((x) => [x[1], x[2]]),
  );
};
const light = block(':root');
const dark = { ...light, ...block(":root\\[data-theme='dark'\\]") };

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// [primer plano, fondo, mínimo]  (4.5 texto normal; 3 componentes no textuales, WCAG 1.4.3 / 1.4.11)
const pairs = [
  ['ink', 'bg', 4.5],
  ['ink', 'surface', 4.5],
  ['ink-muted', 'bg', 4.5],
  ['ink-muted', 'surface', 4.5],
  ['on-primary', 'primary', 4.5],
  ['primary', 'bg', 4.5],
  ['on-trust', 'trust', 4.5],
  ['trust', 'bg', 4.5],
  ['warn-ink', 'warn-bg', 4.5],
  ['danger', 'bg', 4.5],
  ['danger', 'surface', 4.5],
  ['info', 'bg', 4.5],
  ['field-border', 'bg', 3],
  ['field-border', 'surface', 3],
];
let failed = 0;
for (const [name, theme] of [
  ['claro', light],
  ['oscuro', dark],
]) {
  for (const [fg, bg, min] of pairs) {
    const r = ratio(theme[fg], theme[bg]);
    const ok = r >= min;
    if (!ok) failed++;
    console.log(`${ok ? 'OK ' : 'FALLA'} [${name}] ${fg} / ${bg}: ${r.toFixed(2)} (mín. ${min})`);
  }
}
if (failed) {
  console.error(`${failed} pares no cumplen WCAG AA`);
  process.exit(1);
}
