# Cierre de la Fase 4: verificación en un entorno con red

Validación ejecutada por el cliente (12-dic-2026) con Node 24.22.3, pnpm, Prisma 7.10.1 y TypeScript 6.0.3.

## Verificado

- [x] `bootstrap-deps.sh` instala y genera lockfile (con correcciones ADR-024/025).
- [x] `prisma generate`, `pnpm typecheck`, `pnpm lint`, `pnpm format`, `pnpm test` en verde.
- [x] `pnpm contrast` (28 pares WCAG AA) y grafo de módulos sin ciclos.
- [x] `pnpm deps:stable`: único pre-lanzamiento `@visx/*`, transitivo de `prisma → @prisma/studio-core` (devDependency); en allowlist con motivo.

## Pendiente (infraestructura)

Procedimiento actualizado en `docs/operations/validacion-infra.md` (PowerShell; base de aplicación separada, ADR-027). Ningún paso de BD se ha ejecutado todavía.

- [ ] BD local: `docker compose up -d db` saludable; extensiones `postgis`, `pg_trgm`, `unaccent`, `btree_gist` presentes.
- [ ] Migraciones: `foundation` generada y aplicada; migración `audit_log_immutable` creada con `--create-only`; `audit_log` rechaza UPDATE/DELETE/TRUNCATE; `migrate status` sin pendientes.
- [ ] API: `/health/live` 200; `/health/ready` 200 con BD y 500 problem+json sin filtrar detalles sin BD; cabeceras de seguridad y CORS correctos.
- [ ] Docker: la imagen construye, corre como usuario no root, `HEALTHCHECK` en `healthy` y **no contiene `@visx`**.
- [ ] Walking skeleton: `web-public` muestra «API: ok» y cambia entre tema claro y oscuro.
- [ ] Respaldo y restauración: `backup-db.sh` + `restore-check.sh` contra una BD vacía.
- [ ] CI completo en un repositorio real, con acciones fijadas por SHA (Renovate lo hace).
- [ ] Proveedor del piloto: en una BD de prueba de Neon, `CREATE EXTENSION` de las cuatro extensiones.

## Nota (2026-12-12): imágenes de Docker
`minio/minio` ya no se publica (ADR-026) y se retiró del Compose. Imágenes vigentes: `postgis/postgis:17-3.5`, `axllent/mailpit:v1.29.3`.
Si `docker pull` de alguna falla: ejecutar el pull de forma individual y revisar `docker login`/límite de descargas (`toomanyrequests`) y proxy/red.
