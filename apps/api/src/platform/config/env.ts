import { z } from 'zod';

// El valor por defecto va ANTES del transform y en el tipo de ENTRADA ('false'): funciona igual en Zod 3 y 4.
const boolFlag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  DATABASE_URL: z.url(),
  CORS_ORIGINS: z
    .string()
    .min(1)
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  SESSION_COOKIE_NAME: z.string().min(1).default('__Host-sid'),
  SESSION_SECRET: z.string().min(32),
  WORKER_MODE: z.enum(['embedded', 'separate']).default('embedded'),
  FEATURE_VERIFICATION_DOCUMENT_UPLOAD: boolFlag,
});

export type Env = z.infer<typeof schema>;

/** Falla rápido y con mensaje claro si la configuración es inválida. Nunca registra valores. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Configuración inválida. Variables con problemas: ${fields}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production' && env.SESSION_SECRET.startsWith('CAMBIAR')) {
    throw new Error('SESSION_SECRET de ejemplo no permitido en producción');
  }
  return env;
}
