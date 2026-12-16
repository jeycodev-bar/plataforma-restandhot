# ADR-029: Paquetes @visx (alpha) presentes en la imagen de producción, no resolubles en runtime

- Estado: aprobado (2026-12-14)

## Contexto

`@visx/*` 4.x alpha llega al lockfile como dependencia transitiva de `prisma → @prisma/studio-core` (ADR-024, allowlist de `deps:stable`). El allowlist y la validación inicial afirmaban que esos paquetes **no** estaban en la imagen de producción. La validación real (2026-12-14) lo desmintió: `find / -path '*@visx*'` en la imagen devuelve `/app/node_modules/.pnpm/@visx+vendor@4.0.0-alpha.0` y sus subcarpetas (con `d3-path`, `d3-interpolate`, `internmap`). El arnés comprueba ahora que `@visx/vendor` no es resoluble desde el runtime. `/app/node_modules` pesa 360 MB y la imagen 769 MB.

## Hecho verificado y causa

- Verificado: los archivos existen físicamente en el almacén virtual de pnpm de la imagen, y no se resuelven desde la aplicación.
- Causa probable, **no verificada**: pnpm enlaza `prisma` desde `@prisma/client` (dependencia peer) al desplegar con `--prod`, y arrastra su árbol de dependencias.

## Decisión

- Para el piloto se acepta la presencia física con criterio de validación «no resoluble ni cargable desde la aplicación». No se modifica la imagen en esta fase.
- El allowlist y los documentos se corrigen: `runtime: false` significa «no se carga en runtime», no «no está en la imagen».
- Riesgo residual reconocido: superficie de cadena de suministro (un paquete pre-lanzamiento dentro de la imagen) y posibles avisos de escáneres de vulnerabilidades.

## Seguimiento (Fase 7)

Retirar `prisma` y su árbol de la imagen (confirmando primero la causa con `ls /app/node_modules/.pnpm/@prisma+client*/node_modules`) y reducir el tamaño de la imagen. Criterio de aceptación: `find / -path '*@visx*'` sin resultados dentro de la imagen y verificación manteniendo `deps:stable`.
