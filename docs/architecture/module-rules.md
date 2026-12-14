# Reglas entre módulos (verificadas en CI)

Fuente de verdad: `apps/api/src/modules/manifest.ts` y `.dependency-cruiser.cjs`.

1. Un módulo solo importa de otro vía su `index.ts`.
2. Sin ciclos. `availability` y `recommendations` son módulos puros sin dependencias (corrige la Fase 2, donde `catalog↔availability` y `discovery↔recommendations` formaban ciclos).
3. El dominio no importa Express, Prisma, pg-boss, pino ni su propia infraestructura/presentación.
4. Las SPAs nunca importan de `apps/api`; los `packages` nunca importan de `apps`.
5. Cambiar una dependencia permitida exige editar el manifiesto en un PR revisado (CODEOWNERS).
