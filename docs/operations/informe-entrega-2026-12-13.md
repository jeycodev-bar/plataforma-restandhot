# Informe de entrega — Fase 4: API local, integración y validación integral (2026-12-13)

## Revisión 2 (correcciones solicitadas tras revisar los 23 archivos)

| #   | Defecto detectado                                                                                                 | Riesgo                                                          | Corrección                                                                                                                                                                                                                                                  |
| --- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | El respaldo usaba `backups/validate.dump` (nombre fijo) y luego lo eliminaba                                      | Sobrescribir y borrar un respaldo del usuario                   | Carpeta nueva y única `backups/validate-XXXX/` (creada con `mkdtemp`); solo se elimina esa carpeta. En el contenedor, nombres con el identificador de ejecución y comprobación previa `test ! -e`                                                           |
| 2   | `docker rm -f plataforma-api-validate` sin comprobar propiedad                                                    | Eliminar un contenedor ajeno con ese nombre                     | Nombre único por ejecución, etiqueta `com.plataforma.validator=<id>` y eliminación solo si la etiqueta coincide. La imagen también es única y etiquetada; se elimina solo con `--cleanup` y solo si la etiqueta coincide                                    |
| 3   | El preflight leía `DATABASE_URL` solo del `.env`; Prisma y la API dan prioridad a la variable de entorno          | Ejecutar pruebas contra una base distinta (p. ej. `plataforma`) | Se evalúan ambas fuentes; se aborta si cualquiera apunta a otra base o a un host no local. La URL validada se impone a los procesos hijos y todo psql pasa por un único punto que no admite `plataforma`                                                    |
| 4   | `--cleanup` solo borraba la base de la ejecución actual: cada ejecución creaba otra y dejaba huérfana la anterior | Acumulación de bases temporales                                 | Base `plataforma_restore_<id>` con marca de propiedad (`COMMENT ON DATABASE`); `--cleanup` elimina la de la ejecución actual y las de ejecuciones anteriores que lleven la marca. Sin marca o con otro nombre, nunca se toca. Sin `--cleanup` solo se avisa |
| 5   | Si fallaban `pg_dump` o la copia, el arnés seguía hacia la restauración                                           | Restaurar un archivo inexistente o antiguo                      | Cadena de pasos dependientes (`runChain`): el primer FAIL detiene el resto (`SKIP`). Un archivo vacío cuenta como fallo                                                                                                                                     |

### Pruebas ejecutadas en esta revisión (resultados reales)

Sin red, Docker, PostgreSQL, Prisma, TypeScript ni dependencias del proyecto en mi entorno: **no ejecuté** ESLint, Prettier, Vitest, `tsc`, Prisma, la API real, Docker real ni PostgreSQL real.

| Prueba                                                                                                                                                                                                                                                                                     | Resultado                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node --test` de utilidades y comprobaciones del arnés: **35 pruebas** (14 nuevas: identificadores, nombres propios, sentencias administrativas que no se pueden construir para `plataforma`/`plataforma_app`/`postgres`, lista blanca de SQL, fuentes de `DATABASE_URL`, cadena de pasos) | **35/35 correctas**                                                                                                                                                                                                                                                          |
| Simulación completa del arnés (`pnpm` y `docker` simulados) sin banderas: 72 PASS, 0 FAIL                                                                                                                                                                                                  | Correcta; solo se eliminó el contenedor propio; se conservaron la imagen y la base propias con marca                                                                                                                                                                         |
| Simulación con `--cleanup` y recursos preexistentes: archivo `backups/validate.dump` del usuario, contenedor ajeno con otra etiqueta, base antigua con marca, base antigua sin marca y base ajena                                                                                          | Se eliminaron la base y el contenedor de esta ejecución, su imagen y **solo** la base antigua con marca; el archivo del usuario quedó idéntico (hash verificado), el contenedor ajeno y las bases sin marca/ajenas no se tocaron; **0** consultas sobre la base `plataforma` |
| Fallo de `pg_dump`; copia vacía al host; archivo temporal previo en el contenedor                                                                                                                                                                                                          | En los tres casos: FAIL en el paso fallido y SKIP en los demás; **no** se ejecutó `CREATE DATABASE`, `pg_restore` ni copia al contenedor; no quedaron carpetas temporales                                                                                                    |
| `DATABASE_URL` en el entorno apuntando a `plataforma`; `.env` apuntando a `plataforma`; host remoto                                                                                                                                                                                        | Preflight FAIL y todas las fases SKIP; el simulador registró solo `docker version` y `docker compose ps`: ningún `stop`, `build`, `run`, `psql` ni `rm`                                                                                                                      |
| Informes generados                                                                                                                                                                                                                                                                         | Sin contraseñas ni URLs de conexión                                                                                                                                                                                                                                          |

Estas pruebas validan la **lógica y el control de flujo del arnés** con servicios simulados; no demuestran que `docker`, `pg_dump`, `pg_restore` ni Prisma se comporten igual en tu equipo.

## Objetivo

Cerrar lo pendiente de la Fase 4 con una validación integral y reproducible (API local, SPA, Docker, respaldo), y corregir los defectos que el análisis estático del repositorio completo reveló antes de ejecutar nada.

## Defectos encontrados al analizar el repositorio (corregidos)

| #   | Defecto                                                                                             | Efecto si no se corregía                                                          | Corrección                                                                                         |
| --- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1   | `pnpm dev` (`tsx watch src/main.ts`) no leía el `.env` de la raíz; solo `prisma.config.ts` lo hacía | La API fallaba al arrancar con «Configuración inválida»                           | `loadDotenvFile` (solo fuera de producción, sin pisar el entorno) llamado en `main.ts`, con prueba |
| 2   | `package.json` sin `packageManager`                                                                 | `pnpm/action-setup` de CI falla; Docker usaría una versión de pnpm no controlada  | `scripts/pin-pnpm.mjs` fija la versión instalada; el arnés exige que esté fijada                   |
| 3   | Dockerfile copiaba solo 2 de 6 `package.json` del workspace                                         | `pnpm install --frozen-lockfile` podía fallar por lockfile/workspace desalineados | Se copian los 6 manifiestos                                                                        |
| 4   | `pnpm deploy` sin alternativa ante el cambio de pnpm 10                                             | Fallo de build                                                                    | Reintento con `--legacy`                                                                           |
| 5   | `HEALTHCHECK` sin `start-period`                                                                    | Contenedor marcado `unhealthy` durante el arranque                                | `--start-period=20s`                                                                               |
| 6   | `.gitignore` sin `apps/api/src/generated/`                                                          | Se versionaría el cliente generado                                                | Añadido (más `.validation/`)                                                                       |
| 7   | CI sin pruebas de integración ni build ni imagen                                                    | Regresiones de BD/Docker sin detectar                                             | `RUN_DB_TESTS=true`, `pnpm build`, `test:scripts` y un job que construye la imagen                 |

## Archivos

**Nuevos (11):** `apps/api/src/platform/config/load-dotenv.ts` y `.test.ts`; `apps/api/test/database.integration.test.ts`; `scripts/pin-pnpm.mjs`, `validate-lib.mjs` (+ test), `validate-checks.mjs` (+ test), `validate-phase4.mjs`; `docs/decisions/028-…md`; este informe.

**Modificados (12):** `.github/workflows/ci.yml`, `.gitignore`, `.prettierignore`, `README.md`, `apps/api/package.json` (script `generate`), `apps/api/src/main.ts`, `apps/api/vitest.config.ts` (tiempos de espera), `docs/operations/first-run.md`, `docs/operations/validacion-infra.md`, `eslint.config.mjs` (globales de Node y exclusión de `.validation`), `infra/docker/api.Dockerfile`, `package.json` (scripts `test:scripts`, `pin:pnpm`, `validate:phase4`).

**Eliminados:** ninguno. No se tocan dependencias, versiones, migraciones, `docker-compose.yml` ni el `.env`.

## Pruebas ejecutadas por mí (resultados reales)

Entorno de trabajo: sin red, sin Docker/PostgreSQL y con `node_modules` vacíos (los accesos directos de pnpm no se copiaron en el ZIP). Por eso **no pude ejecutar** ESLint, Prettier, TypeScript con tus dependencias, Vitest, Prisma, la API real, Docker ni PostgreSQL.

| Prueba                                                                                                    | Resultado                                                 |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `node --test` de la primera versión del arnés (20 pruebas)                                                | 20/20 correctas; en la Revisión 2 son 35                  |
| Lógica de `loadDotenvFile` (carga, no pisa variables existentes, archivo inexistente) con Node 22         | Correcta                                                  |
| Simulación de extremo a extremo de la primera versión del arnés (ver «Revisión 2» para la versión actual) | 70 comprobaciones PASS en la última pasada de esa versión |
| Sintaxis de `ci.yml`, `package.json` y scripts `.mjs`                                                     | Correcta                                                  |

La simulación valida el **arnés**, no tu sistema: demuestra que sabe detectar un fallo (p. ej. Node < 24 en mi entorno fue marcado `FAIL` y el resto `SKIP`) y que no filtra secretos.

## Limitaciones y riesgos conocidos

- El código TypeScript nuevo (`load-dotenv.ts`, su prueba y `database.integration.test.ts`) **no se ha compilado ni pasado por ESLint estricto ni Prettier**. El arnés los verifica en tu equipo y formatea con Prettier solo los archivos de esta entrega antes de comprobar el formato.
- El mensaje de error de Prisma ante `RAISE EXCEPTION` podría no incluir el texto `append-only`; si ocurre, la prueba de integración lo mostrará y se ajusta la aserción.
- `pnpm deploy` y el comportamiento de `corepack` en la imagen no se han probado.
- Comportamiento real de `docker compose cp`, `pg_dump`, `pg_restore`, etiquetas (`docker inspect`) y `COMMENT ON DATABASE` en tu entorno: simulado, no ejecutado.
- El render visual «API: ok» y el cambio de tema requieren navegador (manual o Playwright en la Fase 5).
- El respaldo del arnés no va cifrado (solo pruebas locales).

## Cómo aplicar

Desde la raíz del repo, con la API y `pnpm dev` detenidos:

```powershell
Expand-Archive -Path .\entrega-fase4-validacion.zip -DestinationPath . -Force
node scripts/pin-pnpm.mjs
pnpm validate:phase4
```

El ZIP corregido reemplaza o añade solo los 23 archivos listados arriba (no incluye `.env`, dependencias ni lockfile). `node scripts/pin-pnpm.mjs` modifica `package.json` una vez; versiona ese cambio.

## Comandos de validación posteriores

`pnpm validate:phase4` genera `.validation/report-<fecha>.md`. Opciones: `--skip=docker,backup`, `--only=static`, `--no-outage`, `--cleanup`. Comparte el informe (no contiene secretos) para cerrar la fase.
