# MOBILITYOS UAE — Free-Tier Production Deployment Guide

Deploy **MOBILITYOS UAE** cleanly on **$0/month free tiers**:

- **Database**: Neon Serverless PostgreSQL
- **Backend API**: Render Free Docker Web Service
- **Frontend UI**: GitHub Pages (`https://anshif20022kt.github.io/mobilityos-uae/`)

---

## 1. Neon Postgres Setup (Database)

1. Sign in to [Neon Console](https://console.neon.tech) and click **New Project**.
2. Set Project Name to `mobilityos-uae`, Postgres version **16**, and choose the closest region (e.g. `eu-central-1` Frankfurt or `ap-southeast-1` Singapore).
3. In **Connection Details**, copy the standard connection string (it looks like `postgresql://neondb_owner:<password>@ep-xxxxx-pooler.aws.neon.tech/neondb?sslmode=require`).
4. Paste that string directly as `DATABASE_URL` in Render.
   - `app.core.config.normalize_asyncpg_database_url()` automatically converts `postgres://` / `postgresql://` to `postgresql+asyncpg://`, maps `sslmode=require` -> `ssl=require`, and strips libpq-only parameters (`channel_binding`, `gssencmode`, `target_session_attrs`) for both the FastAPI app and Alembic migrations.

---

## 2. Render Free Web Service Setup (Backend Docker API)

1. Sign in to [Render Dashboard](https://dashboard.render.com) and click **New + -> Web Service**.
2. Connect the GitHub repository (`anshif20022kt/mobilityos-uae` on branch `main`).
3. Configure service settings:
   - **Name**: `mobilityos-uae-api`
   - **Region**: Same/closest region to your Neon database
   - **Root Directory**: `backend`
   - **Language / Runtime**: **Docker** (`backend/Dockerfile`)
   - **Instance Type**: **Free**
   - **Health Check Path**: `/api/v1/health/ready`
4. Add all **Environment Variables** in Render (`Environment` tab -> **Add Environment Variable**):

| Variable | Value / Example | Required | Notes |
| --- | --- | --- | --- |
| `APP_ENV` | `production` | Yes | Forces `DEBUG=false`, enforces strong `JWT_SECRET_KEY`, and ignores `X-Test-RateLimit`. |
| `DEBUG` | `false` | Yes | Explicit production logging configuration. |
| `DATABASE_URL` | `postgresql://...@ep-...neon.tech/neondb?sslmode=require` | Yes | Paste Neon connection string directly; normalized automatically for `asyncpg`. |
| `JWT_SECRET_KEY` | `<64-char-random-hex-secret>` | Yes | Generate with `openssl rand -hex 32`. Backend refuses to start if default/placeholder or `< 32` chars. |
| `CORS_ORIGINS` | `["https://anshif20022kt.github.io"]` | Yes | Exact scheme + host origin **without trailing slash or path**. Comma-separated `https://anshif20022kt.github.io` is also accepted. |
| `SEED_DEMO` | `true` | Optional | Runs idempotent `python -m app.db.seed_demo_uae` after `alembic upgrade head` & base `seed`. |
| `DEMO_MODE` | `true` | Recommended | Caps document uploads to 2 MB, blocks deactivating/tampering seeded accounts & companies/branches, and enforces strict rate limits on `/auth/login` (20 req/min) & `/documents/upload` (15 req/min). |
| `N8N_WEBHOOK_SECRET` | `<32-char-random-secret>` | Recommended | Generate with `openssl rand -hex 24`. |

5. Click **Create Web Service**.
   - `backend/entrypoint.sh` automatically runs:
     1. `alembic upgrade head`
     2. `python -m app.db.seed` (idempotent)
     3. `python -m app.db.seed_demo_uae` (when `SEED_DEMO=true`, idempotent)
     4. `uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"`
   - Note: Uploaded documents are persisted in PostgreSQL (`documents.file_content`), not Render's ephemeral local disk, so restarts do not lose uploaded files.
6. Copy your Render URL after deploy completes, e.g. `https://mobilityos-uae-api.onrender.com`, and verify `https://mobilityos-uae-api.onrender.com/api/v1/health/ready` returns `{"status":"ready","database":"connected"}`.

---

## 3. GitHub Pages Setup (Frontend)

1. Open your GitHub repository -> **Settings -> Pages**.
2. Under **Build and deployment -> Source**, select **GitHub Actions**.
3. Open **Settings -> Secrets and variables -> Actions -> Variables** tab and click **New repository variable**:

| Variable | Value | Required | Notes |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | `https://mobilityos-uae-api.onrender.com/api/v1` | Yes | Include `/api/v1` with no trailing slash. Used by `.github/workflows/deploy-pages.yml` at build time. |
| `BACKEND_HEALTH_URL` | `https://mobilityos-uae-api.onrender.com/api/v1/health/ready` | Optional | Used by `.github/workflows/keep-alive.yml` every 14 minutes to reduce Render cold starts. (Falls back to `VITE_API_BASE_URL + /health/ready` if omitted.) |

4. Push to `main` (or manually trigger **Actions -> Deploy Frontend to GitHub Pages -> Run workflow**).
5. Open **`https://anshif20022kt.github.io/mobilityos-uae/`**.
   - Production builds automatically set Vite `base: "/mobilityos-uae/"` and use `HashRouter` so all routes (`#/documents`, `#/analytics`, `#/fleet`) work cleanly without server rewrite rules.
   - If the Render free service is sleeping, the frontend displays *"Server is waking up, please wait up to 60 seconds"* and automatically retries every 4 seconds until ready.

---

## 4. Exact CORS Header Format Reference

Browsers send only scheme + host + port in the `Origin` header (`https://anshif20022kt.github.io`, **never** `https://anshif20022kt.github.io/mobilityos-uae/`).

Accepted formats for `CORS_ORIGINS` in Render:

```env
# JSON array (recommended)
CORS_ORIGINS=["https://anshif20022kt.github.io"]

# Or comma-separated list (also supported cleanly)
CORS_ORIGINS=https://anshif20022kt.github.io,http://localhost:5173
```
