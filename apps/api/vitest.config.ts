import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    // Las pruebas de integración usan PostgreSQL real (RUN_DB_TESTS=true): margen para el arranque en frío.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
