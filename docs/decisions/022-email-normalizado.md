# ADR-022: Unicidad de email por campo normalizado

- Estado: propuesta aprobada en revisión (Fase 4)
- Fecha: 2026-12-12

## Decisión y justificación

Se usa `email_normalized` (minúsculas, recortado) con índice único en lugar de `citext`: portable entre proveedores y sin depender de una extensión.

## Consecuencias

Ver docs del repositorio y `docs/operations/first-run.md`.
