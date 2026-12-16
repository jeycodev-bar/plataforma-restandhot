# ADR-026: Sin MinIO en desarrollo local; emulador S3 se elige con el módulo Media

- Estado: aprobada tras la validación de infraestructura (2026-12-12)

## Contexto

`docker compose up` falló con «pull access denied for minio/minio». Según los repositorios de terceros que documentan el cambio, MinIO retiró sus imágenes de la edición comunitaria de Docker Hub y de Quay y archivó la edición comunitaria; las copias en Docker Hub son espejos no oficiales (la más citada es de septiembre de 2025, congelada y con una vulnerabilidad de escalada de privilegios corregida solo en el código fuente).

## Decisión

- Retirar MinIO de `docker-compose.yml`. Ningún código depende de él: el almacenamiento está detrás de un puerto S3 (ADR-009/016).
- No usar espejos no oficiales ni congelados de MinIO.
- Al iniciar el módulo Media (Fase 5, iteración 3) se evaluarán emuladores S3 mantenidos (candidatos: SeaweedFS —imagen oficial `chrislusf/seaweedfs`—, Garage), fijando una etiqueta verificada ese día y una prueba de contrato del puerto S3.
- Producción no se ve afectada: usa un servicio S3-compatible gestionado.

## Consecuencias

El entorno local actual cubre PostgreSQL/PostGIS y correo. Las pruebas de subida de archivos quedan para la iteración de Media.
