import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

/**
 * Carga un archivo .env en `target` SIN pisar variables ya definidas: el entorno real tiene prioridad.
 * Devuelve false si el archivo no existe. Solo se usa fuera de producción (ver main.ts).
 */
export function loadDotenvFile(path: string, target: NodeJS.ProcessEnv = process.env): boolean {
  if (!existsSync(path)) return false;
  const parsed = parseEnv(readFileSync(path, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    if (target[key] === undefined) target[key] = value;
  }
  return true;
}
