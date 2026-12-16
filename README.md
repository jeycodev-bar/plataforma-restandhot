# Plataforma de descubrimiento gastronómico y turístico

Monorepo (pnpm) de un monolito modular: API Express + PostgreSQL/PostGIS y tres SPAs React
(`web-public`, `web-business`, `web-admin`). Marca provisional: vive en `packages/ui/src/tokens.css`.

> **Estado: fundación (Fase 4) instalada y con base de datos migrada; falta ejecutar la validación integral (`pnpm validate:phase4`).** Ver `docs/operations/first-run.md`.

## Arranque rápido (entorno con red)

```bash
corepack enable
bash scripts/bootstrap-deps.sh          # resuelve versiones actuales (mín. 14 días de antigüedad)
cp .env.example .env                     # y reemplazar SESSION_SECRET
docker compose -f infra/docker/docker-compose.yml up -d
pnpm --filter @plataforma/api exec prisma generate
# Crear la base vacía y migrar: ver docs/operations/validacion-infra.md (pasos 1 a 4; no usar migrate reset)
pnpm dev
```

Validación integral (código, BD, API, SPA, Docker, respaldo) en una sola pasada: `node scripts/pin-pnpm.mjs` (una vez) y `pnpm validate:phase4`.

## Estructura

| Ruta                 | Contenido                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `apps/api`           | Monolito modular (`src/modules/*`) + `platform/` (config, errores, logging, http) + worker |
| `apps/web-*`         | SPAs Vite + React (esqueletos)                                                             |
| `packages/contracts` | Contratos Zod de la API pública: **único código compartido** cliente/servidor              |
| `packages/ui`        | Tokens del sistema de diseño y, luego, componentes                                         |
| `infra/docker`       | Dockerfile de la API y Compose de desarrollo                                               |
| `docs/`              | Arquitectura, ADR y operación                                                              |

## Reglas que se verifican en CI

`pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm deps:check` (límites entre módulos, sin ciclos, dominio puro) · `pnpm contrast` (WCAG AA de los tokens).
