// Amplía el tipo Request de Express con el identificador de correlación.
// Se usa el espacio de nombres global `Express` (lo declara @types/express) en lugar de
// `declare module 'express-serve-static-core'`, que pnpm no puede resolver al ser dependencia transitiva.
declare global {
  namespace Express {
    interface Request {
      id?: string;
    }
  }
}

export {};
