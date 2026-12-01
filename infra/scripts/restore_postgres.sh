#!/usr/bin/env bash
set -euo pipefail

BACKUP_FILE="${1:?Usage: restore_postgres.sh <backup_sql_file> [target_db]}"
TARGET_DB="${2:-${POSTGRES_DB:-mobilityos_uae}}"

if [ ! -f "$BACKUP_FILE" ]; then
  echo "Backup file not found: $BACKUP_FILE" >&2
  exit 1
fi

if docker ps --format '{{.Names}}' | grep -q '^mobilityos_postgres$'; then
  docker exec -i mobilityos_postgres psql -U "${POSTGRES_USER:-mobilityos}" -d "$TARGET_DB" < "$BACKUP_FILE"
else
  psql -h "${POSTGRES_HOST:-localhost}" -p "${POSTGRES_PORT:-55432}" -U "${POSTGRES_USER:-mobilityos}" -d "$TARGET_DB" < "$BACKUP_FILE"
fi
echo "Restore completed into database: $TARGET_DB"
