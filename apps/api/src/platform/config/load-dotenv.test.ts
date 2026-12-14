import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadDotenvFile } from './load-dotenv.js';

const dirs: string[] = [];

function tempEnvFile(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'dotenv-'));
  dirs.push(dir);
  const file = join(dir, '.env');
  writeFileSync(file, content);
  return file;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('loadDotenvFile', () => {
  it('carga variables sin pisar las ya definidas en el entorno', () => {
    const target: NodeJS.ProcessEnv = { B: 'del-entorno' };
    const loaded = loadDotenvFile(tempEnvFile('A=1\nB=2\n# comentario\nC="tres"\n'), target);
    expect(loaded).toBe(true);
    expect(target).toEqual({ A: '1', B: 'del-entorno', C: 'tres' });
  });

  it('devuelve false y no modifica nada si el archivo no existe', () => {
    const target: NodeJS.ProcessEnv = {};
    expect(loadDotenvFile(join(tmpdir(), 'no-existe-nunca', '.env'), target)).toBe(false);
    expect(target).toEqual({});
  });
});
