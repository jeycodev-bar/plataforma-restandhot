#!/usr/bin/env bash
# Prueba de restauración: descifra un respaldo y lo restaura en una base TEMPORAL; falla si no restaura.
set -euo pipefail
: "${1:?uso: restore-check.sh <archivo.enc>}" "${RESTORE_DATABASE_URL:?base vacía de prueba}" "${BACKUP_PASSPHRASE:?}"
openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in "$1" | gunzip | psql "$RESTORE_DATABASE_URL" -v ON_ERROR_STOP=1 -q
psql "$RESTORE_DATABASE_URL" -tAc "SELECT count(*) FROM city" >/dev/null && echo "Restauración verificada"
