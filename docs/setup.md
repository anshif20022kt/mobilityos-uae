# MOBILITYOS UAE — Setup, Configuration & Testing Guide

## 1. Environment Configuration

Copy the environment template before starting local services:

```bash
cp .env.example .env
```

Key settings in `.env`:
- `DATABASE_URL` / `TEST_DATABASE_URL`: PostgreSQL `asyncpg` connection strings.
- `JWT_SECRET_KEY`: Must be replaced with a cryptographically random 256-bit secret before any non-development deployment (`APP_ENV=staging` or `production` rejects the default dev key).
- `DEFAULT_CURRENCY`: `AED`
- `DEFAULT_VAT_RATE`: `5.00`
- `DEFAULT_TIMEZONE`: `Asia/Dubai`

## 2. Option A: Docker Compose (Recommended)

```bash
docker compose up --build
```

Services:
- PostgreSQL: `localhost:5432`
- FastAPI Backend + Swagger UI: `http://localhost:8000/docs`
- React Vite Frontend: `http://localhost:5173`

## 3. Option B: Local Development

### Backend (Python 3.11+ / FastAPI)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"

# Apply database migrations and load UAE seed data
alembic upgrade head
python -m app.db.seed

# Start API server
uvicorn app.main:app --reload --port 8000
```

### Frontend (React + TypeScript + Vite)
```bash
cd frontend
npm install
npm run dev
```

## 4. Automated Verification

### Backend Tests & Linting
```bash
cd backend
.venv/bin/ruff check app tests
.venv/bin/pytest -v
```

### Frontend Type-Check & Production Build
```bash
cd frontend
npm run build
```

## 5. Seeded UAE Demo Accounts

| Persona | Email | Password | Scope |
|---|---|---|---|
| Group CEO (Superadmin) | `tariq.almaktoum@alnoor.ae` | `Group123!` | All 3 companies, all 7 branches across 5 Emirates |
| Group Finance Controller | `nadia.hassan@alnoor.ae` | `Finance123!` | `ANPM` & `ANFL`, all branches |
| Dubai Branch Manager | `khalid.alnuaimi@alnoor.ae` | `Dubai123!` | `ANPM` only, restricted strictly to `DXB-HQ` |
| Northern Emirates Supervisor | `reem.almansoori@alnoor.ae` | `Sharjah123!` | `ANAT` only, restricted to `SHJ-IND` & `AJM-01` |
| Compliance Auditor | `omar.alketbi@alnoor.ae` | `Audit123!` | `ANPM` & `ANFL`, read-only + audit trail |
