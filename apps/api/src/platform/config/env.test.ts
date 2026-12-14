import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  CORS_ORIGINS: 'http://localhost:5173, http://localhost:5174',
  SESSION_SECRET: 'x'.repeat(40),
};

describe('loadEnv', () => {
  it('aplica valores por defecto y transforma tipos', () => {
    const env = loadEnv(valid);
    expect(env.PORT).toBe(3000);
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:5173', 'http://localhost:5174']);
    expect(env.FEATURE_VERIFICATION_DOCUMENT_UPLOAD).toBe(false);
  });

  it('falla rápido sin revelar valores', () => {
    expect(() => loadEnv({ ...valid, SESSION_SECRET: 'corto' })).toThrow(/SESSION_SECRET/);
    expect(() => loadEnv({ ...valid, SESSION_SECRET: 'corto' })).not.toThrow(/corto/);
  });

  it('rechaza el secreto de ejemplo en producción', () => {
    expect(() =>
      loadEnv({ ...valid, NODE_ENV: 'production', SESSION_SECRET: 'CAMBIAR_' + 'x'.repeat(30) }),
    ).toThrow(/producción/);
  });
});
