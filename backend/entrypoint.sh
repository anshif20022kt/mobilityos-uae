#!/bin/sh
set -eu

alembic upgrade head
python -m app.db.seed

if [ "${SEED_DEMO:-false}" = "true" ]; then
  python -m app.db.seed_demo_uae
fi

exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
