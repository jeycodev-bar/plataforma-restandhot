#!/usr/bin/env bash
# Instala dependencias resolviendo las versiones ACTUALES al momento de ejecutarse.
# pnpm-workspace.yaml aplica minimumReleaseAge (14 días). Ejecutar una sola vez en un entorno con red;
# luego revisar `git diff`, correr `pnpm typecheck && pnpm test` y versionar pnpm-lock.yaml.
set -euo pipefail
corepack enable
# Prisma: versiones EXACTAS y estables de la línea 7 (prisma 8 es candidato a lanzamiento). Los tres paquetes deben coincidir.
# Verificar la última 7.x estable con: pnpm view prisma versions --json | grep '"7\.'
PRISMA_VERSION="${PRISMA_VERSION:-7.10.1}"
# TypeScript: línea 6.0.x. typescript-eslint 8.x declara soporte para TypeScript < 6.1; TypeScript 7 (compilador nativo) aún no es compatible.
TS_VERSION="${TS_VERSION:-6.0.3}"
pnpm add -w -D --save-exact "typescript@${TS_VERSION}" eslint @eslint/js typescript-eslint prettier @commitlint/cli @commitlint/config-conventional dependency-cruiser vitest husky
pnpm --filter @plataforma/api add express helmet cors zod pino pg-boss "@prisma/client@${PRISMA_VERSION}" "@prisma/adapter-pg@${PRISMA_VERSION}"
pnpm --filter @plataforma/api add -D "prisma@${PRISMA_VERSION}" tsx supertest @types/express @types/cors @types/supertest @types/node vitest
pnpm --filter @plataforma/contracts add zod
pnpm --filter @plataforma/contracts add -D vitest
for app in web-public web-business web-admin; do
  pnpm --filter "@plataforma/$app" add react react-dom react-router @tanstack/react-query
  pnpm --filter "@plataforma/$app" add -D vite @vitejs/plugin-react @types/react @types/react-dom vitest
  pnpm --filter "@plataforma/$app" add @plataforma/contracts@workspace:* @plataforma/ui@workspace:*
done
node scripts/check-stable-deps.mjs
echo "Listo. Verificar compatibilidad cruzada: pnpm -r typecheck && pnpm test && pnpm lint && pnpm deps:check"
