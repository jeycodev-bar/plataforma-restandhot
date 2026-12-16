# Imagen de producción de la API (multi-stage, usuario no root). Contexto de build: raíz del monorepo.
# La versión de pnpm sale del campo "packageManager" de package.json (ver scripts/pin-pnpm.mjs).
FROM node:24-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/* \
    && corepack enable
WORKDIR /repo

FROM base AS build
# Manifiestos de TODOS los paquetes del workspace: pnpm valida el lockfile contra el workspace completo.
COPY .npmrc pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/web-public/package.json apps/web-public/
COPY apps/web-business/package.json apps/web-business/
COPY apps/web-admin/package.json apps/web-admin/
COPY packages/contracts/package.json packages/contracts/
COPY packages/ui/package.json packages/ui/
RUN pnpm install --frozen-lockfile --filter @plataforma/api...
COPY tsconfig.base.json ./
COPY apps/api apps/api
COPY packages/contracts packages/contracts
# prisma.config.ts lee DATABASE_URL al cargarse; para generar el cliente basta un valor ficticio (no se conecta).
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build pnpm --filter @plataforma/api exec prisma generate \
    && pnpm --filter @plataforma/api build
# pnpm 10 cambió "deploy"; si falla en modo normal se reintenta con --legacy.
# pnpm 10: despliegue compatible con dependencias no inyectadas.
RUN pnpm --filter @plataforma/api deploy --legacy --prod /out

FROM node:24-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out /app
COPY --from=build /repo/apps/api/dist /app/dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s CMD node -e "fetch('http://localhost:3000/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
