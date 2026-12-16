/** Reglas de arquitectura verificadas en CI (ver docs/architecture/module-rules.md). */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      from: { pathNot: '^apps/api/src/generated/prisma/' },
      to: { circular: true },
    },
    {
      name: 'modules-only-via-index',
      comment: 'Un módulo solo puede importar de otro a través de su index.ts',
      severity: 'error',
      from: { path: '^apps/api/src/modules/([^/]+)/' },
      to: {
        path: '^apps/api/src/modules/[^/]+/.+',
        pathNot: ['^apps/api/src/modules/$1/', '^apps/api/src/modules/[^/]+/index\\.ts$'],
      },
    },
    {
      name: 'domain-is-pure',
      comment: 'El dominio no importa framework, ORM ni infraestructura',
      severity: 'error',
      from: { path: '^apps/api/src/modules/[^/]+/domain/' },
      to: {
        path: ['node_modules/(express|@prisma|pg-boss|pino)', '/infrastructure/', '/presentation/'],
      },
    },
    {
      name: 'web-never-imports-api',
      severity: 'error',
      from: { path: '^apps/web-' },
      to: { path: '^apps/api/' },
    },
    {
      name: 'packages-never-import-apps',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
  ],
  options: { tsPreCompilationDeps: true, doNotFollow: { path: 'node_modules' } },
};
