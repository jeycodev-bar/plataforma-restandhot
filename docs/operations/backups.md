# Respaldos del piloto

1. Programar `scripts/backup-db.sh` (cron o job del proveedor) con `DATABASE_URL` y `BACKUP_PASSPHRASE` (secreto, fuera del repo).
2. Copiar el archivo `.enc` a almacenamiento externo; conservar rotación (p. ej. 7 diarios + 4 semanales).
3. **Probar la restauración** con `scripts/restore-check.sh` al menos mensualmente y antes de cada migración destructiva.
4. Objetivos de piloto: RPO ≤ 24 h, RTO ≤ 8 h. Los de producción (RPO 1 h, RTO 4 h) requieren PITR de pago.
