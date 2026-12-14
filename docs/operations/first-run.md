# Cierre de la Fase 4: verificación en un entorno con red

Validación ejecutada por el cliente (12-dic-2026) con Node 24.22.3, pnpm, Prisma 7.10.1 y TypeScript 6.0.3.

## Verificado

- [x] `bootstrap-deps.sh` instala y genera lockfile (con correcciones ADR-024/025).
- [x] `prisma generate`, `pnpm typecheck`, `pnpm lint`, `pnpm format`, `pnpm test` en verde (antes de la entrega del 13-dic).
- [x] `pnpm contrast` (28 pares WCAG AA) y grafo de módulos sin ciclos.
- [x] `pnpm deps:stable`: único pre-lanzamiento `@visx/*`, transitivo de `prisma → @prisma/studio-core` (devDependency); en allowlist con motivo.
- [x] Docker Compose: PostgreSQL 17.5 + PostGIS 3.5.2 y Mailpit saludables.
- [x] Migraciones sobre `plataforma_app` (ADR-027): `extensions`, `foundation` y `audit_log_immutable`; `Database schema is up to date!`.
- [x] `audit_log` append-only: INSERT permitido; UPDATE, DELETE y TRUNCATE rechazados; sin filas residuales.
- [x] Extensiones operativas: PostGIS, `unaccent`, similitud trigrama, `btree_gist`.

## Pendiente: ejecutar el arnés (`pnpm validate:phase4`)

Cubre en una sola pasada lo que falta de la Fase 4. Ver `docs/operations/validacion-infra.md` (sección 0.1) y el informe generado en `.validation/`.

- [ ] API local arranca con `pnpm --filter @plataforma/api dev` leyendo el `.env` de la raíz; `/health/live` 200; `/health/ready` 200 con BD y 500 problem+json sin filtrar detalles sin BD; cabeceras de seguridad, CORS y `x-request-id`.
- [ ] La API se recupera sola tras detener y reiniciar la BD.
- [ ] Pruebas de integración contra PostgreSQL real (`apps/api/test/database.integration.test.ts`) en verde.
- [ ] `pnpm build` de todo el monorepo.
- [ ] Walking skeleton: Vite compila `web-public`, el proxy llega a la API. Verificación visual de «API: ok» y del tema oscuro: manual.
- [ ] Docker: la imagen construye, corre como usuario no root, `HEALTHCHECK` en `healthy`, sin `@visx` y sin `.env`.
- [ ] Respaldo (`pg_dump`) y restauración en una base nueva, con migraciones, tablas y triggers verificados.

## Pendiente fuera del arnés

- [ ] CI completo en un repositorio real, con acciones fijadas por SHA (Renovate lo hace).
- [ ] Proveedor del piloto: en una BD de prueba de Neon, `CREATE EXTENSION` de las cuatro extensiones.

## Notas

- 2026-12-12: `minio/minio` ya no se publica (ADR-026). Imágenes vigentes: `postgis/postgis:17-3.5`, `axllent/mailpit:v1.29.3`.
- 2026-12-13: la API ahora carga el `.env` de la raíz fuera de producción (antes `pnpm dev` no lo leía y habría fallado con «Configuración inválida»). Se fija `packageManager` con `scripts/pin-pnpm.mjs`.
