# Imagen de producción de la API (multi-stage, usuario no root). Contexto de build: raíz del monorepo.
FROM node:24-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY .npmrc pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
RUN pnpm install --frozen-lockfile --filter @plataforma/api...
COPY tsconfig.base.json ./
COPY apps/api apps/api
COPY packages/contracts packages/contracts
# prisma.config.ts lee DATABASE_URL al cargarse; para generar el cliente basta un valor ficticio (no se conecta).
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build pnpm --filter @plataforma/api exec prisma generate \
 && pnpm --filter @plataforma/api build
RUN pnpm --filter @plataforma/api deploy --prod /out

FROM node:24-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out /app
COPY --from=build /repo/apps/api/dist /app/dist
COPY --from=build /repo/apps/api/prisma /app/prisma
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://localhost:3000/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
