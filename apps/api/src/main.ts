import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';
import { loadEnv } from './platform/config/env.js';
import { loadDotenvFile } from './platform/config/load-dotenv.js';
import { createApp } from './platform/http/app.js';
import { createLogger } from './platform/logging/logger.js';

// En desarrollo, el .env de la raíz del monorepo alimenta la configuración (el entorno real tiene prioridad).
// En producción las variables vienen del entorno del contenedor y no se lee ningún archivo.
if (process.env.NODE_ENV !== 'production') {
  loadDotenvFile(resolve(import.meta.dirname, '../../../.env'));
}

const env = loadEnv();
const logger = createLogger(env);
// Prisma 7 exige un driver adapter; la conexión usa DATABASE_URL ya validada.
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });

const app = createApp({
  env,
  logger,
  checkDatabase: async () => {
    await prisma.$queryRaw`SELECT 1`;
  },
});

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, 'API escuchando');
});

// Apagado ordenado: deja de aceptar conexiones y cierra la base de datos.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    logger.info({ signal }, 'Apagando');
    server.close(() => {
      void prisma.$disconnect().finally(() => process.exit(0));
    });
  });
}

// WORKER_MODE=embedded: el worker corre en este proceso (piloto). En "separate" se ejecuta worker.ts.
if (env.WORKER_MODE === 'embedded') {
  void import('./worker.js').then((m) => {
    m.startWorker(env, logger);
  });
}
