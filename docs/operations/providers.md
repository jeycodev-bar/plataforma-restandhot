# Proveedores del piloto sin costo (verificado el 12-dic-2026)

Criterio de selección (ADR-016): contenedores estándar, PostgreSQL con **PostGIS, `pg_trgm`, `unaccent`, `btree_gist`** y plan de salida a pago.

## Base de datos: Neon (candidato principal)

Fuentes: documentación de Neon (extensiones, actualizada 2026-11-04; límites del plan Free, actualizada 2026-11-03/09).

- **Extensiones:** la lista oficial incluye `postgis` y `pg_trgm` (y `citext`). **`unaccent` y `btree_gist` no aparecieron en los fragmentos revisados: confirmarlo con `CREATE EXTENSION` antes de elegir.**
- **Plan Free:** 100 proyectos; por proyecto 1 GB de almacenamiento y 100 CU-hours/mes; autoescala hasta 2 CU; **suspensión por inactividad tras 5 min que no se puede desactivar**; historial de restauración de **6 horas** (tope 1 GB de cambios). Al agotar un límite mensual, el cómputo se suspende hasta el siguiente mes; los datos no se borran.
- **Consecuencias para el piloto:** primera petición tras inactividad con latencia de arranque en frío; **no hay respaldo diario ni PITR de 7+ días** → `scripts/backup-db.sh` programado es obligatorio; 1 GB limita volumen (sin archivos de verificación, ADR-018).
- **Plan de salida:** plan de pago permite desactivar suspensión y ampliar el historial de restauración (7–30 días según plan). Precios vigentes: consultar la página de precios al decidir.
- Nota: algunas páginas de Neon indexadas muestran cifras antiguas (p. ej. 0,5 GB); prevalecen las de noviembre de 2026.

## Alternativa: Supabase Free

Según un comparativo del propio Neon (nov-2026, a contrastar con la fuente oficial de Supabase): 500 MB, hasta 2 proyectos activos y pausa por inactividad.

## Pendiente de verificar al elegir (no asumido)

Hosting de la API (contenedor con arranque en frío), hosting estático con CDN y cabeceras CSP, almacenamiento S3-compatible, email transaccional y tiles de mapas: leer términos vigentes de cada uno en ese momento.
