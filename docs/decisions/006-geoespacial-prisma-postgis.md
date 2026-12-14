# ADR-006: Prisma + SQL aislado para PostGIS

- Estado: propuesta aprobada en revisión (Fase 4)
- Fecha: 2026-12-12

## Decisión y justificación

Prisma para CRUD y migraciones; columnas `geography` como `Unsupported` y consultas con SQL parametrizado en un repositorio dedicado, probado contra BD real.

## Consecuencias

Ver docs del repositorio y `docs/operations/first-run.md`.
