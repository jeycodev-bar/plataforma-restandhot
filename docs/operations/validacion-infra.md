# Validación de infraestructura (Fase 4): procedimiento

**Entorno principal: Windows PowerShell**, desde la raíz del repo (carpeta con `pnpm-workspace.yaml`).
Última actualización: 2026-12-13. Cada paso declara su efecto con una etiqueta:

| Etiqueta      | Significado                                               |
| ------------- | --------------------------------------------------------- |
| `[LECTURA]`   | No modifica archivos ni la base de datos.                 |
| `[ARCHIVOS]`  | Crea o edita archivos del repo. No toca la base de datos. |
| `[BD]`        | Escribe en PostgreSQL. Se indica si es reversible.        |
| `[PROHIBIDO]` | No ejecutar sin autorización expresa del responsable.     |

## 0. Estado real

Verificado por el cliente en su máquina (2026-12-12):

- [x] Docker Engine 29.10.1 y Compose v5.8.1.
- [x] Imágenes `postgis/postgis:17-3.5` y `axllent/mailpit:v1.29.3` descargadas; `plataforma-db-1` y `plataforma-mailpit-1` saludables.
- [x] PostgreSQL 17.5 (x86_64) accesible desde PowerShell en `localhost:5432`.
- [x] Prisma 7.10.1 carga `prisma.config.ts` y `schema.prisma`; `prisma migrate status` conecta (código de salida 1 por migración pendiente).
- [x] Node 24.22.3, TypeScript 6.0.3, `prisma generate`, `typecheck`, `lint`, `format`, `test`, `deps:stable`.
- [x] Pasos 1 a 5 ejecutados y validados por el cliente (2026-12-12): base `plataforma_app` vacía, extensiones, `foundation` y `audit_log_immutable` aplicadas (3 migraciones, `Database schema is up to date!`); `INSERT` en `audit_log` permitido; `UPDATE`, `DELETE` y `TRUNCATE` rechazados con `audit_log es append-only`; 0 filas residuales; PostGIS 3.5, `unaccent` y similitud trigrama operativos.
- [x] La base `plataforma` original (con `spatial_ref_sys`, `tiger` y `topology` de la imagen) permanece intacta y sin uso (ADR-027).

**Resultado de la validación integral (2026-12-14):** 72 PASS, 0 FAIL, 5 WARN (ver `first-run.md`). Pendiente: nueva ejecución del CI del PR #1 tras registrar el falso positivo de Gitleaks y validación de Neon.

### 0.1 Camino rápido (recomendado): una sola ejecución

Los pasos 6 a 9 y las comprobaciones de código se automatizan con un arnés que escribe un informe en `.validation/` (carpeta ignorada por git, sin secretos).

```powershell
node scripts/pin-pnpm.mjs        # una sola vez: fija "packageManager" (Docker y CI lo necesitan); versiona el cambio
pnpm validate:phase4             # todo: static, database, api (+SPA y caída de BD), docker, backup
```

Opciones: `--skip=docker,backup`, `--only=static`, `--no-outage` (no detiene la BD), `--cleanup` (elimina los recursos temporales **propios** que de otro modo se conservan: ver más abajo).
Requisitos: Docker en ejecución con `db` y `mailpit` saludables; puertos 3000, 5173 y 3011 libres (detén cualquier `pnpm dev` abierto); `DATABASE_URL` apuntando a `plataforma_app` en un host local.

**Antes de cualquier prueba** el arnés comprueba las dos fuentes de `DATABASE_URL`: la variable de entorno de la sesión (que prevalece, porque ni Prisma ni la API pisan variables ya definidas) y el `.env`. Si cualquiera apunta a otra base (en particular `plataforma`) o a un host no local, aborta sin ejecutar nada más. A los procesos hijos se les impone exactamente la URL validada, y toda consulta pasa por un único punto que solo admite `plataforma_app`, la base temporal propia de esa ejecución o sentencias administrativas autorizadas para bases con el patrón del arnés.

**Recursos temporales y propiedad.** Cada ejecución tiene un identificador único (`AAAAMMDDHHMMSS_xxxxxx`) y solo crea o elimina recursos con ese identificador:

| Recurso                        | Nombre                                                                                           | Protección                                                                               | Limpieza                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Respaldo en el host            | carpeta nueva `backups/validate-XXXX/` (creada por el sistema; nunca reutiliza ni pisa archivos) | Se elimina solo esa carpeta                                                              | Siempre                                                                                       |
| Archivos en el contenedor `db` | `/tmp/plataforma-validate-<id>.dump` y `…-restore.dump`                                          | Se comprueba que no existan antes (`test ! -e`)                                          | Siempre                                                                                       |
| Contenedor de prueba           | `plataforma-api-validate-<id>` con etiqueta `com.plataforma.validator=<id>`                      | Solo se elimina si la etiqueta coincide con la ejecución actual                          | Siempre                                                                                       |
| Imagen                         | `plataforma-api:validate-<id>` con la misma etiqueta                                             | Solo se elimina si la etiqueta coincide                                                  | Solo con `--cleanup`                                                                          |
| Base de restauración           | `plataforma_restore_<id>` con marca `plataforma-validator:<id>`                                  | El nombre solo se construye con el patrón del arnés; solo se eliminan bases con la marca | Con `--cleanup`: la de esta ejecución **y** las de ejecuciones anteriores que lleven la marca |

Contenedores o bases de ejecuciones anteriores sin marca, o ajenos al arnés, nunca se tocan; solo se avisa de su existencia.

**Fallos en el respaldo.** Los pasos de la fase `backup` son dependientes: si falla `pg_dump`, la copia al host o la comprobación de rutas, el resto se marca `SKIP` («No se ejecuta: falló …») y no se crea ni se restaura nada. Un archivo vacío se considera fallo.

Qué hace y qué no: ejecuta `prisma generate`, `deps:stable`, `contrast`, formato (con `prettier --write` solo sobre los archivos de esa entrega), `lint`, `typecheck`, `deps:check`, `build` y `test` con las pruebas de integración contra PostgreSQL real (no destructivas); arranca la API y la SPA, comprueba cabeceras, CORS, errores RFC 9457, detiene y reinicia `db` para verificar que la API se recupera; construye la imagen, la ejecuta con un contenedor propio (`plataforma-api-validate`) y la comprueba; y valida un respaldo restaurándolo en una base nueva propia. **No ejecuta** `migrate reset`, `db push`, `down -v` ni borra volúmenes o bases existentes. Los pasos manuales de abajo quedan como referencia.

## 1. Reglas de seguridad de esta validación

- `[PROHIBIDO]` `prisma migrate reset`, `prisma db push`, `docker compose down -v`, `docker volume rm`, `docker system prune --volumes`, `DROP DATABASE` sobre una base que no sea de prueba creada en este documento.
- Si Prisma pregunta si desea **reiniciar (reset) la base de datos**, responder **No** (o `Ctrl+C`) y reportar el mensaje completo. Nunca aceptar un reset.
- Si Prisma devuelve **P3005** («The database schema is not empty»), detenerse y reportar.
- Un `docker compose stop` no borra datos; `down` sin `-v` tampoco, pero no lo usamos aquí.
- Antes de cualquier cambio de BD: confirmar que `DATABASE_URL` apunta a `plataforma_app`.

Funciones auxiliares (pegar una vez por sesión de PowerShell):

```powershell
$compose = 'infra/docker/docker-compose.yml'
function Invoke-Psql([string]$Db, [string]$Sql) {
  docker compose -f $compose exec -T db psql -U plataforma -d $Db -v ON_ERROR_STOP=1 -c $Sql
}
```

## 2. Por qué una base de datos de aplicación separada (ADR-027)

La imagen PostGIS instala sus extensiones en la base inicial (`plataforma`) al crear el volumen. Eso deja allí `public.spatial_ref_sys` y objetos de `tiger`/`topology`, que **no pertenecen a nuestros modelos**. Prisma Migrate compara la base real con una base «sombra» limpia donde reproduce nuestras migraciones; una base inicial que ya trae objetos genera dudas sobre si se considera vacía (P3005), si hay deriva (drift) y si el diff incluye operaciones sobre esas tablas.

Solución: Prisma administra una **base nueva y vacía (`plataforma_app`)**. Nuestra migración `extensions` instala PostGIS dentro del historial, igual que en la base sombra, de modo que ambas son idénticas por construcción. La base `plataforma` original queda intacta y sin uso.

## 3. Paso 1 — Base de aplicación

**1.1 `[LECTURA]` Confirmar la pertenencia de `spatial_ref_sys` a la extensión y listar bases**

```powershell
Invoke-Psql plataforma "select c.relname, d.deptype from pg_class c join pg_depend d on d.objid = c.oid and d.classid = 'pg_class'::regclass join pg_extension e on e.oid = d.refobjid where c.relname = 'spatial_ref_sys'"
Invoke-Psql plataforma "\l"
```

Esperado: `spatial_ref_sys` con `deptype = e` (miembro de extensión: PostgreSQL no permite borrarla suelta). `plataforma_app` **no** debe existir todavía; si existe, detenerse y reportar.

**1.2 `[BD]` Crear la base vacía** (reversible: solo se elimina esta base nueva si algo sale mal)

```powershell
Invoke-Psql plataforma "CREATE DATABASE plataforma_app"
Invoke-Psql plataforma_app "\dx"
Invoke-Psql plataforma_app "\dt public.*"
```

Esperado: `CREATE DATABASE`; `\dx` solo con `plpgsql`; sin tablas.

**1.3 `[ARCHIVOS]` Apuntar `.env` a la nueva base** — editar `DATABASE_URL` a mano en VS Code (evita problemas de codificación): cambiar el final `/plataforma` por `/plataforma_app`. Luego, verificar sin mostrar secretos:

```powershell
$line = Get-Content .env | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
$u = [Uri]($line -replace '^DATABASE_URL=', '')
"base={0} host={1} puerto={2}" -f $u.AbsolutePath.TrimStart('/'), $u.Host, $u.Port
```

Esperado: `base=plataforma_app host=localhost puerto=5432`.

**1.4 `[LECTURA]` Estado de Prisma**

```powershell
cd apps\api
pnpm exec prisma migrate status
"exit code: $LASTEXITCODE"
cd ..\..
```

Esperado: una migración encontrada (`20261212000000_extensions`), sin aplicar; código 1; **sin P3005 y sin pregunta de reset**.

## 4. Paso 2 — Aplicar la migración de extensiones

**2.1 `[BD]` Aplicación explícita** (`migrate deploy` solo aplica migraciones existentes; no crea ni reinicia nada)

```powershell
cd apps\api
pnpm exec prisma migrate deploy
cd ..\..
```

**2.2 `[LECTURA]` Verificar**

```powershell
Invoke-Psql plataforma_app "\dx"
Invoke-Psql plataforma_app "select migration_name, finished_at is not null as terminada from _prisma_migrations"
```

Esperado: `postgis`, `pg_trgm`, `unaccent`, `btree_gist` (y `plpgsql`); una fila `20261212000000_extensions` terminada. Aparece además `spatial_ref_sys` en `public`: es parte de PostGIS.

## 5. Paso 3 — Migración `foundation`

**3.1 `[ARCHIVOS]` Crear sin aplicar**

```powershell
cd apps\api
pnpm exec prisma migrate dev --create-only --name foundation
cd ..\..
```

Si Prisma pregunta por un reset o detecta deriva: **responder No**, copiar el mensaje y detenerse. La carpeta nueva debe ordenarse después de `20261212000000_extensions` (su prefijo UTC es posterior).

**3.2 `[LECTURA]` Inspeccionar el SQL antes de aplicarlo**

```powershell
$mig = Get-ChildItem apps\api\prisma\migrations -Directory | Where-Object Name -like '*_foundation'
$mig.Name
$sql = Get-Content (Join-Path $mig.FullName 'migration.sql')
"CREATE TYPE: "  + ($sql | Select-String 'CREATE TYPE').Count      # esperado 3
"CREATE TABLE: " + ($sql | Select-String 'CREATE TABLE').Count     # esperado 8
"CREATE UNIQUE INDEX: " + @($sql | Select-String 'CREATE UNIQUE INDEX').Count   # esperado 5
"CREATE INDEX: " + @($sql | Select-String 'CREATE INDEX').Count                  # esperado 4 (no incluye UNIQUE)
"FOREIGN KEY: " + @($sql | Select-String 'FOREIGN KEY').Count                    # esperado 3
$sql | Select-String 'geography'                                                 # esperado: city.bounds geography(Polygon,4326)
# Sentencias prohibidas (esperado: sin salida). `DELETE` solo se busca como sentencia (DELETE FROM) porque las claves foráneas llevan ON DELETE.
$sql | Select-String -Pattern '^\s*(DROP|TRUNCATE|DELETE\s+FROM|ALTER\s+EXTENSION)|spatial_ref_sys|CREATE\s+EXTENSION'
```

**Criterio de aprobación:** 3 tipos, 8 tablas, 5 índices únicos, 4 índices, 3 claves foráneas, la columna `geography` y **ninguna** sentencia `DROP`, `TRUNCATE`, `DELETE FROM`, `ALTER EXTENSION` ni `CREATE EXTENSION`, ni mención de `spatial_ref_sys`. Si aparece alguna, **no aplicar**: enviar el SQL completo. No editar la migración sin revisión.

**3.3 `[BD]` Aplicar y comprobar**

```powershell
cd apps\api
pnpm exec prisma migrate dev
pnpm exec prisma migrate status
cd ..\..
```

Esperado: `Database schema is up to date!` y 2 migraciones aplicadas. Comprobar con `Invoke-Psql plataforma_app "\dt public.*"` que existen las 8 tablas más `_prisma_migrations` y `spatial_ref_sys`. Versionar `migration_lock.toml` y las carpetas de migración.

## 6. Paso 4 — Trigger de auditoría append-only

**4.1 `[ARCHIVOS]` Crear la migración vacía**

```powershell
cd apps\api
pnpm exec prisma migrate dev --create-only --name audit_log_immutable
cd ..\..
```

**4.2 `[ARCHIVOS]` Incorporar el SQL.** Opción recomendada: abrir en VS Code `apps\api\prisma\migrations\<fecha>_audit_log_immutable\migration.sql` y pegar debajo del comentario el contenido de `apps\api\prisma\sql\audit_log_immutable.sql`. Alternativa por consola (el archivo creado por Prisma ya contiene un comentario, por lo que no está vacío):

```powershell
$m = Get-ChildItem apps\api\prisma\migrations -Directory | Where-Object Name -like '*_audit_log_immutable' | Select-Object -First 1
$file = Join-Path $m.FullName 'migration.sql'
Get-Content apps\api\prisma\sql\audit_log_immutable.sql -Raw -Encoding UTF8 | Add-Content -Path $file -Encoding UTF8
Get-Content $file
```

**4.3 `[BD]` Aplicar**

```powershell
cd apps\api
pnpm exec prisma migrate dev
pnpm exec prisma migrate status
cd ..\..
```

Esperado: `Database schema is up to date!` con 3 migraciones.

## 7. Paso 5 — Pruebas de la base de datos

Cada prueba debe **fallar** con `audit_log es append-only`. Las dos primeras corren en una sola transacción: al fallar, se revierte también el `INSERT`, así que no queda ninguna fila.

```powershell
# [BD, se revierte] UPDATE bloqueado
Invoke-Psql plataforma_app "insert into audit_log(id, actor_type, action, entity_type) values (gen_random_uuid(), 'SYSTEM', 'prueba', 'x'); update audit_log set action = 'y' where action = 'prueba'"
# [BD, se revierte] DELETE bloqueado
Invoke-Psql plataforma_app "insert into audit_log(id, actor_type, action, entity_type) values (gen_random_uuid(), 'SYSTEM', 'prueba', 'x'); delete from audit_log where action = 'prueba'"
# [BD] TRUNCATE bloqueado (la tabla está vacía; el trigger de sentencia igual debe rechazarlo)
Invoke-Psql plataforma_app "truncate audit_log"
# [LECTURA] No quedó ninguna fila
Invoke-Psql plataforma_app "select count(*) from audit_log"      # esperado 0
# [LECTURA] Extensiones operativas
Invoke-Psql plataforma_app "select postgis_version(), unaccent('canción')"   # unaccent devuelve cancion
```

Si algún `UPDATE`/`DELETE` **no** falla, la fila de prueba queda y el trigger no existe: detenerse y reportar.

## 8. Paso 6 — API local

Terminal A: `pnpm --filter @plataforma/api dev`. Terminal B (usar `curl.exe`; `curl` a secas es un alias de `Invoke-WebRequest`):

```powershell
curl.exe -i http://localhost:3000/api/v1/health/live
curl.exe -i http://localhost:3000/api/v1/health/ready
curl.exe -i -H "Origin: https://malicioso.example" http://localhost:3000/api/v1/health/live
```

Esperado: 200 con `x-request-id` y cabeceras de `helmet`; `ready` 200; la tercera **sin** `access-control-allow-origin`.

Prueba con la base caída (**detener, no eliminar**): `docker compose -f $compose stop db`, luego `curl.exe -i http://localhost:3000/api/v1/health/ready` (esperado: 500 `application/problem+json` sin texto de la BD) y `docker compose -f $compose start db`.

## 9. Paso 7 — Imagen Docker

```powershell
docker build -f infra/docker/api.Dockerfile -t plataforma-api:dev .
docker run --rm --entrypoint id plataforma-api:dev                       # uid 1000 (node), no root
docker run --rm --entrypoint sh plataforma-api:dev -c "find / -path '*@visx*' -not -path '/proc/*' 2>/dev/null | head -3"   # presente en el almacén de pnpm, no resoluble (ADR-029)
$b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); $secret = [Convert]::ToBase64String($b)
docker run -d --name api-test -p 3001:3000 -e NODE_ENV=production -e CORS_ORIGINS=http://localhost:5173 -e "SESSION_SECRET=$secret" -e "DATABASE_URL=postgresql://plataforma:plataforma@host.docker.internal:5432/plataforma_app" plataforma-api:dev
Start-Sleep -Seconds 40
docker inspect --format '{{.State.Health.Status}}' api-test              # healthy
curl.exe -i http://localhost:3001/api/v1/health/ready
docker rm -f api-test                                                     # solo el contenedor de prueba, sin datos
```

Si `pnpm deploy` falla durante el build (cambios de pnpm 10), añadir `--legacy` y registrar el cambio.

## 10. Paso 8 — Walking skeleton

Terminal A: `pnpm --filter @plataforma/api dev`. Terminal B: `pnpm --filter @plataforma/web-public dev` → `http://localhost:5173` debe mostrar «API: ok». En la consola del navegador, `document.documentElement.dataset.theme = 'dark'` cambia al tema oscuro. Además, `pnpm build` debe pasar en todo el monorepo.

## 11. Paso 9 — Respaldo y restauración (sin scripts bash)

Los `.sh` del repo requieren Git Bash o WSL. En PowerShell se usa `pg_dump`/`pg_restore` del propio contenedor (versión idéntica al servidor). Este respaldo **no va cifrado**: solo para pruebas locales; el cifrado queda en `scripts/backup-db.sh`.

```powershell
New-Item -ItemType Directory -Force backups | Out-Null
docker compose -f $compose exec -T db sh -c "pg_dump -U plataforma -Fc plataforma_app > /tmp/p.dump"      # [LECTURA] sobre la BD
docker compose -f $compose cp db:/tmp/p.dump backups\p.dump
Invoke-Psql plataforma "CREATE DATABASE plataforma_restore"                                               # [BD] base de prueba nueva
docker compose -f $compose cp backups\p.dump db:/tmp/r.dump
docker compose -f $compose exec -T db pg_restore -U plataforma -d plataforma_restore --no-owner /tmp/r.dump
Invoke-Psql plataforma_restore "select count(*) from city"                                                # esperado 0 (tabla existe)
Invoke-Psql plataforma_restore "\dx"
```

Limpieza (`[BD]`, solo la base de prueba que creaste arriba; leer el nombre dos veces antes de ejecutar): `Invoke-Psql plataforma "DROP DATABASE plataforma_restore"`. `backups\` está en `.gitignore`.

## 12. Paso 10 — Neon (solo extensiones, sin datos reales)

En una base **nueva y vacía** del plan gratuito, en su editor SQL:

```sql
CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent; CREATE EXTENSION IF NOT EXISTS btree_gist;
SELECT extname FROM pg_extension ORDER BY 1;
```

Si alguna falla, el proveedor no cumple el criterio de ADR-016. Las migraciones del proyecto repiten estas instrucciones sobre una base vacía, igual que en local.

## 13. Paso 11 — CI

El workflow se ejecutó en el repositorio real mediante el PR #1. La estrategia de base de datos (`plataforma_app` creada vacía antes de `migrate deploy`) fue validada por CI.

Resultados: `docker`, `verify (24)` y `verify (26)` PASS; `security` FAIL por un falso positivo de Gitleaks en un literal sintético de `scripts/validate-lib.test.mjs` (línea 33). La excepción específica por huella está preparada en `.gitleaksignore`, pendiente de una nueva ejecución. Las acciones están fijadas por SHA (Renovate).

## 14. Registro de resultados

| Paso                    | Resultado      | Fecha      | Observaciones                                                                                                                                                                                                                    |
| ----------------------- | -------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Base de aplicación    | **completado** | 2026-12-12 | `plataforma_app` creada vacía (solo `plpgsql`); `plataforma` intacta; `migrate status` sin P3005 ni reset                                                                                                                        |
| 2 Extensiones           | **completado** | 2026-12-12 | `migrate deploy` aplicó `20261212000000_extensions`; `postgis`, `pg_trgm`, `unaccent`, `btree_gist` instaladas                                                                                                                   |
| 3 Foundation            | **completado** | 2026-12-12 | SQL revisado (3 tipos, 8 tablas, 5+4 índices, 3 FK, sin sentencias prohibidas); aplicada; `Database schema is up to date!`                                                                                                       |
| 4 Trigger de auditoría  | **completado** | 2026-12-12 | `20261212225638_audit_log_immutable` aplicada; 2 triggers habilitados; 3 migraciones terminadas                                                                                                                                  |
| 5 Pruebas BD            | **completado** | 2026-12-12 | INSERT permitido; UPDATE/DELETE/TRUNCATE rechazados; 0 filas; extensiones operativas. Ahora también automatizadas en `database.integration.test.ts`                                                                              |
| 6 API local             | **completado** | 2026-12-14 | `/health/live` y `/health/ready` 200; cabeceras, CORS y 404 problem+json; sin BD → 500 sin filtrar detalles; la API se recupera sola                                                                                             |
| 7 Imagen Docker         | **completado** | 2026-12-14 | Usuario no root, `healthy`, sin `.env`; `@visx` presente pero no resoluble (ADR-029); imagen de 769 MB (Fase 7)                                                                                                                  |
| 8 Walking skeleton      | **completado** | 2026-12-14 | Vite compila, el proxy llega a la API; «API: ok» confirmado a mano; sin selector de tema (Fase 5)                                                                                                                                |
| 9 Respaldo/restauración | **completado** | 2026-12-14 | Restauración en base propia verificada (3 migraciones, 10 tablas, 2 triggers, PostGIS); respaldo sin cifrar                                                                                                                      |
| 10 Neon                 | pendiente      |            | Antes de elegir proveedor del piloto (Fase 7)                                                                                                                                                                                    |
| 11 CI                   | en curso       | 2026-12-14 | PR #1: `docker`, `verify (24)` y `verify (26)` PASS; `security` FAIL por falso positivo de Gitleaks en un literal sintético de prueba. Excepción específica por huella preparada en `.gitleaksignore`; pendiente nueva ejecución |
