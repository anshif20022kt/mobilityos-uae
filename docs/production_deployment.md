# MOBILITYOS UAE — Production Deployment, Backup & Rollback Guide

## 1. Pre-Deployment Checklist

1. Set `APP_ENV=production` and `DEBUG=false` in environment variables (never commit `.env`).
2. Set a unique 256-bit `JWT_SECRET_KEY` (the application refuses startup in `production` if the default dev secret is present).
3. Configure `N8N_WEBHOOK_SECRET` with a strong HMAC-SHA256 shared secret.
4. Restrict `CORS_ORIGINS` strictly to your HTTPS frontend domain(s).
5. Supply live ERP/AI credentials only when connecting real environments (`ODOO_URL`, `ODOO_DB`, `ODOO_USERNAME`, `ODOO_API_KEY`, `SAP_BASE_URL`, `SAP_CLIENT_ID`, `LLM_API_BASE`, `LLM_API_KEY`).

## 2. Database Backup & Verification

Take a consistent snapshot prior to every migration or release rollout:

```bash
chmod +x infra/scripts/backup_postgres.sh infra/scripts/restore_postgres.sh
./infra/scripts/backup_postgres.sh
```

Verify restore into an isolated verification database before cutting over:

```bash
./infra/scripts/restore_postgres.sh infra/backups/mobilityos_uae_<timestamp>.sql mobilityos_uae_verify
```

## 3. Release Rollout & Health Verification

```bash
docker compose up --build -d
docker compose ps
curl -f http://localhost:8000/api/v1/health/ready
```

All services declare Docker `healthcheck` probes (`postgres`, `backend`, `frontend`).

## 4. Rollback Procedure

1. Stop application containers while preserving PostgreSQL data:
   `docker compose stop backend frontend`
2. Roll back Alembic schema if the release introduced a migration:
   `cd backend && alembic downgrade -1`
3. Restore database snapshot if data rollback is required:
   `./infra/scripts/restore_postgres.sh infra/backups/mobilityos_uae_<pre_release>.sql`
4. Check out the previous release Git tag/commit (`git checkout <commit>`) and run `docker compose up --build -d backend frontend`.

## 5. Observability & Security Controls

- **Structured JSON Logs**: All HTTP requests emit `request_id` (`X-Request-ID`), method, path, and `duration_ms`.
- **Rate Limiting**: Sliding-window per-IP/scope throttling returns `429 RATE_LIMIT_EXCEEDED` with `X-RateLimit-Limit` and `X-RateLimit-Remaining`.
- **MFA & Session Revocation**: RFC 6238 TOTP MFA enrollment/verification (`/api/v1/security/mfa/*`) and refresh-token revocation (`/api/v1/security/sessions/*`).
