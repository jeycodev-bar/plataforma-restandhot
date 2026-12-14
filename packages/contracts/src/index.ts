// Contratos de la API pública: ÚNICO código compartido entre frontend y backend (ADR-005).
// Nunca exportar entidades de dominio, esquemas de Prisma ni reglas de autorización.
export * from './problem.js';
export * from './health.js';
