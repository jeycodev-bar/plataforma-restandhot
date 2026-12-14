# ADR-027: Prisma administra una base de aplicación separada de la base inicial de la imagen PostGIS

- Estado: **aprobado por el cliente** (2026-12-12)
- Verificación local (2026-12-12): la base `plataforma_app` vacía aceptó `migrate deploy` sin P3005 ni solicitud de reset; el SQL de `foundation` no contuvo operaciones sobre `spatial_ref_sys`. Esta evidencia vale para una base vacía donde PostGIS entra por migración; no se ha verificado el comportamiento de Prisma sobre la base inicial de la imagen.

## Contexto

La imagen `postgis/postgis` instala PostGIS, topology, tiger geocoder y fuzzystrmatch en la base indicada por `POSTGRES_DB`. Esa base queda «no vacía» (`public.spatial_ref_sys`, esquemas `tiger` y `topology`) y sin `_prisma_migrations`. Prisma Migrate documenta que una base no vacía sin historial requiere baselining (P3005) y que ante deriva o conflicto de historial `migrate dev` ofrece reiniciar la base. No se pudo verificar en la documentación cómo trata Prisma las tablas pertenecientes a extensiones.

## Decisión

Usar una base nueva y vacía (`plataforma_app`) para el esquema de la aplicación. La migración `20261212000000_extensions` instala las extensiones dentro del historial; la base sombra de Prisma y la base real quedan idénticas por construcción. La base inicial `plataforma` no se modifica ni se elimina.

## Alternativas descartadas

- Baselining de la base inicial: marcaría como aplicada una migración que no instaló tres de las cuatro extensiones, o exigiría instalarlas a mano fuera del historial.
- Declarar `spatial_ref_sys` como tabla externa de Prisma (`tables.external`): función en Preview; añade configuración y dependencia de una característica no estable. Se reconsidera solo si el SQL revisado contiene operaciones sobre esa tabla.
- Cambiar `POSTGRES_DB` en Compose: no afecta a un volumen ya creado y obligaría a recrearlo.

## Consecuencias

`DATABASE_URL` apunta a `plataforma_app` en local y CI; en Neon la base inicial ya está vacía. Cada migración se inspecciona antes de aplicarse (`--create-only` + revisión del SQL).
