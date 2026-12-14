# ADR-025: TypeScript fijado en 6.0.x

- Estado: aprobada tras la validación de Fase 4 (2026-12-12)

## Contexto

La instalación resolvió `typescript 7.0.2` (compilador nativo), pero `typescript-eslint 8.74.0` declara soporte solo para versiones menores que 6.1. Con TS 7 el lint de tipos queda sin respaldo oficial.

## Decisión

Fijar `typescript@6.0.3` exacto en la raíz y forzarlo con `overrides` de pnpm para que ningún paquete traiga otra versión. Reevaluar TS 7 cuando typescript-eslint, Prisma, Vite y Vitest declaren soporte explícito, mediante un PR dedicado.

## Consecuencias

Se pierde la velocidad del compilador nativo por ahora. A cambio, el lint con tipos, el generador de Prisma y el resto de herramientas corren sobre una versión soportada.
