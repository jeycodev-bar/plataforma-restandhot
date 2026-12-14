import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import type { Env } from '../config/env.js';
import { errorHandler, notFoundHandler } from '../errors/problem.js';

export interface AppDeps {
  env: Env;
  logger: Logger;
  /** Verifica la base de datos para /health/ready. */
  checkDatabase: () => Promise<void>;
}

export function createApp({ env, logger, checkDatabase }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    req.id = req.header('x-request-id') ?? randomUUID();
    res.setHeader('x-request-id', req.id);
    next();
  });
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
  app.use(express.json({ limit: '100kb' }));

  const v1 = express.Router();
  v1.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });
  v1.get('/health/ready', async (_req, res, next) => {
    try {
      await checkDatabase();
      res.json({ status: 'ok' });
    } catch (err) {
      next(err);
    }
  });
  // Los routers de cada módulo se montan aquí (Fase 5): v1.use('/public', discoveryRouter) ...
  app.use('/api/v1', v1);

  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return app;
}
