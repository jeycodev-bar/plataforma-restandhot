# ADR-024: Prisma 7 con versiones exactas y verificación de pre-lanzamientos

- Estado: aprobada tras incidente de la validación de Fase 4 (2026-12-12)

## Contexto

`bootstrap-deps.sh` instaló `prisma 8.1.0-dev.12` junto a `@prisma/client 7.10.1`. Prisma 8 es candidato a lanzamiento y la versión instalada era un build de desarrollo; además el esquema usaba el formato anterior a Prisma 7.

## Decisión

- Fijar `prisma`, `@prisma/client` y `@prisma/adapter-pg` a la misma versión **exacta** de la línea 7 estable.
- Adaptar al formato de Prisma 7: URL en `prisma.config.ts`, generador `prisma-client` con `output`, y driver adapter `@prisma/adapter-pg`.
- `.npmrc` con `save-exact` y `engine-strict`; `pnpm deps:stable` falla en CI si el lockfile contiene versiones dev/rc/beta/canary.
- Migrar a Prisma 8 solo cuando sea estable, mediante un PR dedicado con su ADR.
