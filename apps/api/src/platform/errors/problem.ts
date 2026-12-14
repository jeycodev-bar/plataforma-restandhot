import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from 'pino';
import { AppError } from './app-error.js';

export interface Problem {
  type: string;
  title: string;
  status: number;
  code: string;
  detail?: string;
  requestId?: string;
  errors?: readonly { field: string; message: string }[];
}

export const notFoundHandler: RequestHandler = (req, res) => {
  const body: Problem = {
    type: 'about:blank',
    title: 'Recurso no encontrado',
    status: 404,
    code: 'NOT_FOUND',
    ...(req.id ? { requestId: req.id } : {}),
  };
  res.status(404).type('application/problem+json').json(body);
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  // El cuarto parámetro es obligatorio para que Express lo reconozca como manejador de errores.
  return (err, req, res, _next) => {
    const known = err instanceof AppError;
    const status = known ? err.status : 500;
    if (!known) logger.error({ err, requestId: req.id }, 'Error no controlado');
    const body: Problem = {
      type: 'about:blank',
      title: known ? err.message : 'Error interno',
      status,
      code: known ? err.code : 'INTERNAL',
      ...(req.id ? { requestId: req.id } : {}),
      ...(known && err.details ? { errors: err.details } : {}),
    };
    res.status(status).type('application/problem+json').json(body);
  };
}
