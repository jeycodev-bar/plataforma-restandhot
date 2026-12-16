# ADR-028: Arnés de validación automatizado y pruebas de integración no destructivas

- Estado: aprobado y validado en ejecución real el 2026-12-14 (72 PASS, 0 FAIL)

## Contexto

La validación de infraestructura avanzaba con pasos manuales pequeños. Además, al revisar el código se encontraron defectos latentes que solo aparecen al ejecutar: `pnpm dev` no leía el `.env` de la raíz, CI y Docker no fijaban la versión de pnpm y el Dockerfile copiaba solo parte de los manifiestos del workspace.

## Decisión

- `scripts/validate-phase4.mjs` (Node, multiplataforma) ejecuta código, BD, API, SPA, Docker y respaldo en una pasada, con informe en `.validation/` sin secretos. Su lógica (utilidades y comprobaciones HTTP) tiene pruebas con `node:test`.
- Las comprobaciones manuales de la base pasan a `apps/api/test/database.integration.test.ts` (activadas con `RUN_DB_TESTS=true`, solo contra `plataforma_app` o `plataforma_test`, no destructivas: cada escritura termina en una excepción que revierte). También corren en CI.
- La API lee el `.env` de la raíz solo fuera de producción y sin pisar variables del entorno.
- `packageManager` se fija con `scripts/pin-pnpm.mjs`; Docker y CI usan esa versión.

## Consecuencias

Las regresiones de BD, errores RFC 9457 y configuración se detectan en CI. El render visual de la SPA no se automatiza hasta la Fase 5 (Playwright).

## Salvaguardas (revisión del 2026-12-13)

- Identificador único por ejecución y recursos propios con marca (etiquetas Docker, comentario de base de datos, carpeta temporal nueva); el arnés nunca elimina recursos sin comprobar esa propiedad.
- `DATABASE_URL` efectiva (entorno y `.env`) validada antes de cualquier prueba: debe ser `plataforma_app` en un host local; se impone a los procesos hijos.
- Todas las consultas psql pasan por un único punto con lista de bases permitidas; la base `plataforma` nunca es admitida.
- Pasos dependientes en cadena: un fallo detiene los siguientes en lugar de operar con archivos inexistentes o antiguos.
