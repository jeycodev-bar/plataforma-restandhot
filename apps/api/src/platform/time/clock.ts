/** Reloj inyectable: permite pruebas deterministas de vigencias y zonas horarias (ADR-012). */
export interface Clock {
  now(): Date;
}
export const systemClock: Clock = { now: () => new Date() };
export const fixedClock = (iso: string): Clock => ({ now: () => new Date(iso) });
