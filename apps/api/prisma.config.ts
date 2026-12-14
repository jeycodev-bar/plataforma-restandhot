import { resolve } from 'node:path';
import { defineConfig, env } from 'prisma/config';

// Carga el .env de la raíz del monorepo si existe (Node >= 20.12). En CI/producción las variables vienen del entorno.
try {
  process.loadEnvFile(resolve(import.meta.dirname, '../../.env'));
} catch {
  /* sin .env: se usa el entorno del proceso */
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: env('DATABASE_URL') },
});
