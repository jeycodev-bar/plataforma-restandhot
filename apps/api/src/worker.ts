import type { Logger } from 'pino';
import type { Env } from './platform/config/env.js';

/** Punto de entrada de trabajos asíncronos (pg-boss: imágenes, expiración de menús, agregados, emails). */
export function startWorker(_env: Env, logger: Logger): void {
  logger.info('Worker iniciado (sin trabajos registrados todavía: Fase 5)');
}
