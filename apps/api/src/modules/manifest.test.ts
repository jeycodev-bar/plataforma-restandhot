import { describe, expect, it } from 'vitest';
import { MODULES } from './manifest.js';

const graph: Record<string, readonly string[]> = MODULES;

describe('manifest de módulos', () => {
  it('toda dependencia declarada existe como módulo', () => {
    for (const [name, deps] of Object.entries(graph)) {
      for (const d of deps) expect(graph, `${name} -> ${d}`).toHaveProperty(d);
    }
  });

  it('no tiene ciclos', () => {
    const state = new Map<string, 'visiting' | 'done'>();
    const visit = (n: string, path: string[]): void => {
      if (state.get(n) === 'done') return;
      if (state.get(n) === 'visiting') throw new Error(`Ciclo: ${[...path, n].join(' -> ')}`);
      state.set(n, 'visiting');
      for (const d of graph[n] ?? []) visit(d, [...path, n]);
      state.set(n, 'done');
    };
    expect(() => {
      for (const n of Object.keys(graph)) visit(n, []);
    }).not.toThrow();
  });
});
