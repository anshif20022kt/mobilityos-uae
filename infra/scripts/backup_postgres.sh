#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:-./infra/backups}"
TIMESTAMP="$(date -u +%Y%m%d_%H%M%S)"
mkdir -p "$BACKUP_DIR"

if docker ps --format '{{.Names}}' | grep -q '^mobilityos_postgres$'; then
  OUT_FILE="${BACKUP_DIR}/mobilityos_uae_${TIMESTAMP}.sql"
  docker exec mobilityos_postgres pg_dump -U "${POSTGRES_USER:-mobilityos}" "${POSTGRES_DB:-mobilityos_uae}" > "$OUT_FILE"
  echo "Backup written: $OUT_FILE ($(wc -c < "$OUT_FILE") bytes)"
else
  OUT_FILE="${BACKUP_DIR}/mobilityos_uae_local_${TIMESTAMP}.sql"
  pg_dump -h "${POSTGRES_HOST:-localhost}" -p "${POSTGRES_PORT:-55432}" -U "${POSTGRES_USER:-mobilityos}" "${POSTGRES_DB:-mobilityos_uae}" > "$OUT_FILE"
  echo "Backup written: $OUT_FILE ($(wc -c < "$OUT_FILE") bytes)"
fi
