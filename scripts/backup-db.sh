#!/usr/bin/env bash
# Respaldo cifrado de PostgreSQL (piloto sin costo). Requiere: pg_dump, openssl. Ver docs/operations/backups.md
set -euo pipefail
: "${DATABASE_URL:?}" "${BACKUP_PASSPHRASE:?}"
mkdir -p backups
out="backups/plataforma-$(date -u +%Y%m%dT%H%M%SZ).sql.gz.enc"
pg_dump --no-owner --no-privileges "$DATABASE_URL" | gzip -9 | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -out "$out"
echo "Respaldo creado: $out (copiar a almacenamiento externo y verificar con scripts/restore-check.sh)"
