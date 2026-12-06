#!/bin/sh
set -eu

now_ms() {
  python -c "import time; print(int(time.perf_counter() * 1000))" 2>/dev/null || echo "$(date +%s)000"
}

START_MS=$(now_ms)
SEED_MARKER_FILE="${SEED_MARKER_FILE:-/tmp/.mobilityos_seed_marker}"
export SEED_MARKER_FILE

T0=$(now_ms)
alembic upgrade head
T1=$(now_ms)
ALEMBIC_MS=$((T1 - T0))

SEED_STATUS="skipped"
SEED_MS=0

if [ "${FORCE_SEED:-false}" = "true" ]; then
  T_S0=$(now_ms)
  python -m app.db.seed
  if [ "${SEED_DEMO:-false}" = "true" ]; then
    python -m app.db.seed_demo_uae
    touch "${SEED_MARKER_FILE}.demo"
  fi
  touch "${SEED_MARKER_FILE}"
  T_S1=$(now_ms)
  SEED_MS=$((T_S1 - T_S0))
  SEED_STATUS="forced"
elif [ -f "${SEED_MARKER_FILE}" ] && { [ "${SEED_DEMO:-false}" != "true" ] || [ -f "${SEED_MARKER_FILE}.demo" ]; }; then
  SEED_STATUS="skipped_marker"
else
  set +e
  python -m app.db.seed_check
  CHECK_RC=$?
  set -e

  if [ "${CHECK_RC}" -eq 0 ]; then
    SEED_STATUS="skipped_db_marker"
  elif [ "${CHECK_RC}" -eq 11 ]; then
    T_S0=$(now_ms)
    if [ "${SEED_DEMO:-false}" = "true" ]; then
      python -m app.db.seed_demo_uae
      touch "${SEED_MARKER_FILE}.demo"
    fi
    touch "${SEED_MARKER_FILE}"
    T_S1=$(now_ms)
    SEED_MS=$((T_S1 - T_S0))
    SEED_STATUS="seeded_demo_only"
  else
    T_S0=$(now_ms)
    python -m app.db.seed
    if [ "${SEED_DEMO:-false}" = "true" ]; then
      python -m app.db.seed_demo_uae
      touch "${SEED_MARKER_FILE}.demo"
    fi
    touch "${SEED_MARKER_FILE}"
    T_S1=$(now_ms)
    SEED_MS=$((T_S1 - T_S0))
    SEED_STATUS="seeded_full"
  fi
fi

END_MS=$(now_ms)
TOTAL_MS=$((END_MS - START_MS))
echo "[startup] alembic_ms=${ALEMBIC_MS} seed_status=${SEED_STATUS} seed_ms=${SEED_MS} pre_uvicorn_ms=${TOTAL_MS}"

if [ "${SKIP_SERVER:-false}" = "true" ]; then
  exit 0
fi

exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
