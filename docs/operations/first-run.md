# Cierre de la Fase 4: verificación en un entorno con red

Validación ejecutada por el cliente con Node 24.22.3 en Windows, pnpm 10.28.2, Prisma 7.10.1 y TypeScript 6.0.3.
Informe del arnés: `.validation/report-2026-12-14T13-11-32-950Z.md` (ejecución `20261214131046_dc0c4d`): **72 PASS, 0 FAIL, 5 WARN, 0 SKIP**.

## Verificado

- [x] Código: `prisma generate`, `deps:stable`, `contrast`, pruebas de los scripts (35), `format`, `lint`, `typecheck`, `deps:check`, `build` de todo el monorepo y `test` con pruebas de integración contra PostgreSQL real.
- [x] Base de datos: Docker Compose (PostgreSQL 17.5 + PostGIS 3.5.2, Mailpit), migraciones `extensions`, `foundation` y `audit_log_immutable` sobre `plataforma_app` (ADR-027), `audit_log` append-only, extensiones operativas. La base original `plataforma` permanece intacta.
- [x] API local con `pnpm --filter @plataforma/api dev` leyendo el `.env` de la raíz: `/health/live` y `/health/ready` en 200, cabeceras de seguridad, CORS, `x-request-id`, 404 problem+json.
- [x] Caída y recuperación de la base: sin BD, `/health/ready` devuelve 500 problem+json sin filtrar detalles, `/health/live` sigue en 200, y la API se recupera sola al volver la BD.
- [x] SPA `web-public`: Vite compila los módulos, el proxy `/api` llega a la API, el build genera `dist/index.html`. El cliente confirmó manualmente que la interfaz muestra «API: ok».
- [x] Imagen Docker: construye, corre como usuario no root, `HEALTHCHECK` en `healthy`, sin archivos `.env`, y la API contenerizada pasa las mismas comprobaciones HTTP. Observación: ver ADR-029 (`@visx` presente en el almacén de pnpm, no resoluble).
- [x] Respaldo y restauración: `pg_dump` y `pg_restore` en una base propia; migraciones, tablas, triggers y PostGIS verificados.

## Advertencias aceptadas (WARN)

- Render visual y tema: no automatizable sin navegador. El tema oscuro se aplica con `prefers-color-scheme`; el selector manual se construye en la UI de cuenta de la Fase 5.
- La imagen de validación y las bases `plataforma_restore_*` de prueba se conservan; `pnpm validate:phase4 --cleanup` las elimina.
- El respaldo del arnés no está cifrado (solo pruebas locales).

## Pendiente fuera de la Fase 4

- [ ] CI del PR #1: `docker`, `verify (24)` y `verify (26)` PASS; `security` falló por un falso positivo de Gitleaks asociado a un valor sintético de prueba (línea 33 de `scripts/validate-lib.test.mjs`). La excepción específica por huella está incluida en esta corrección; queda pendiente una nueva ejecución del CI para verificarla.
- [ ] Proveedor del piloto: verificar `CREATE EXTENSION` de las cuatro extensiones en una base de prueba de Neon, antes de elegir proveedor (Fase 7).
- [ ] Fase 7: reducir la imagen (769 MB) y retirar `prisma` y su árbol, incluido `@visx` (ADR-029); ejecutar `scripts/backup-db.sh` (cifrado, requiere bash).

## Notas

- 2026-12-12: `minio/minio` ya no se publica (ADR-026). Imágenes vigentes: `postgis/postgis:17-3.5`, `axllent/mailpit:v1.29.3`.
- 2026-12-13: la API carga el `.env` de la raíz fuera de producción; `packageManager` fijado con `scripts/pin-pnpm.mjs`.
