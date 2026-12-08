# MOBILITYOS UAE — Enterprise Automotive ERP, CRM & AI Operations Platform

[![MOBILITYOS UAE CI](https://github.com/anshif20022kt/mobilityos-uae/actions/workflows/ci.yml/badge.svg)](https://github.com/anshif20022kt/mobilityos-uae/actions/workflows/ci.yml)

**MOBILITYOS UAE** (Release **2.3.0**) is a multi-company, branch-isolated enterprise operating platform built for **Al Noor Mobility Group** across **Dubai, Abu Dhabi, Sharjah, Ajman, and Al Ain**. It integrates fleet operations, car rentals, a token-isolated Customer Portal & Admin Customer Desk, UAE 5% VAT accounting, workshop servicing, procurement, MoHRE/WPS payroll compliance, bilingual OCR ingestion (`ara+eng`), and RBAC-governed AI intelligence into one cohesive FastAPI + React + PostgreSQL platform.

---

## System Architecture

```mermaid
flowchart TD
    UI["React 18 + TypeScript + Vite Frontend (EN/AR RTL, Toast, Search Ctrl+K)"] --> API["FastAPI REST API (/api/v1)"]
    API --> SEC["JWT Auth, TOTP MFA, Sliding-Window Rate Limiter & Immutable Audit Trail"]
    API --> TEN["Multi-Company (ANPM / ANFL / ANAT) & Branch RBAC Enforcement"]
    TEN --> OPS["Operations: CRM, Fleet, Rentals, Finance (5% VAT PDF), Workshop, Procurement"]
    TEN --> HR["HR & UAE Labour Compliance (Emirates ID, EOSB, WPS SIF & PDF)"]
    TEN --> DOC["Document OCR Pipeline (Tesseract ara+eng + poppler + pypdf Fallback)"]
    TEN --> AI["LangGraph AI Agents, pgvector RAG & Scikit-Learn Predictive Models"]
    OPS --> PG["PostgreSQL + pgvector"]
    HR --> PG
    DOC --> PG
    AI --> PG
    OPS -. "Adapter Queue / Outbox" .-> EXT["Odoo Community / SAP S/4HANA / n8n Webhooks (HMAC-SHA256)"]
```

---

## Key Capabilities (Releases 1.0 – 2.0)

- **Multi-Company & Emirate Branch Isolation**: Supports **ANPM** (`Al Noor Premium Motors`), **ANFL** (`Al Noor Fleet Leasing`), and **ANAT** (`Al Noor Automotive Trading`) across 7 UAE branches (`DXB-HQ`, `AUH-01`, `DXB-AQZ`, `AUH-MSF`, `AAN-01`, `SHJ-IND`, `AJM-01`) with strict `X-Company-Id` / `X-Branch-Id` scoping and foreign-key boundary verification.
- **Enterprise Auth, Security & Governance**: Argon2 password hashing, JWT access/refresh token rotation, optional TOTP MFA, active session revocation, environment-gated rate limiting (`X-Test-RateLimit` restricted to `development` and `test`), and filterable Security & Audit trail (`status`, `user`, `module`, `date_from`/`date_to`) with JSON state inspection drawer.
- **Core UAE Automotive Modules**:
  - **CRM & Sales Pipeline**: Corporate/VIP accounts, 15-digit UAE TRN and `+971` phone validation, 360° customer views, churn risk, and data-quality indicators.
  - **Fleet & Available Rental Cars (R2.0)**: Emirate plate validation, vehicle specs (`seats`, `transmission`, `fuel_type`, `colour`, `features`, daily mileage cap, daily/weekly/monthly AED rates & deposit), Fleet Cards/Table view toggle with custom inline SVG vehicle illustrations, real-time Rentals **Available Cars** catalog (`GET /api/v1/rentals/available-vehicles`) checking active rental overlaps + open workshop jobs + Mulkiya/insurance expiry, instant 5% UAE VAT quote + quotation PDF (`GET /api/v1/rentals/vehicles/{id}/quote-pdf`), 90-day visual availability calendar, and one-click **Book Now** contract handover prefill.
  - **Finance, Workshop & Procurement**: Customer/vendor VAT ledger, bank reconciliation, job cards with QA release, PO approvals, GRN + 3-way matching, and Odoo/SAP adapter queue visibility.
  - **HR & UAE Labour Compliance**: Emirates ID (`784-YYYY-NNNNNNN-C`) validation, Emiratisation metrics, UAE Labour Law EOSB gratuity estimator, duplicate-guarded WPS payroll preparation, and branch-confidential WPS SIF/PDF exports.
- **Bilingual Document OCR (`ara+eng`)**: Image and scanned/digital PDF ingestion powered by **Tesseract OCR (`ara+eng`)**, `poppler-utils` (`pdftoppm`), and `pypdf` with automatic fallback to pasted hint text, curated 20-file UAE sample loader (`sample_data/uae_documents/`), mismatch/expiry detection, newest-first searchable table, and extracted-fields drawer.
- **AI Agents & Predictive ML**: Controlled LangGraph tool-calling agents (with human approval queuing for mutations), pgvector knowledge retrieval, structured domain briefing cards, and offline-trained scikit-learn RandomForest/KMeans risk models (`data/training/`, `backend/ml/`).
- **UX, Performance & Localization**: Full English / Arabic language toggle (`localStorage`-persisted) with RTL layout across all operational modules (Command Centre, Documents OCR, Fleet, CRM, Rentals, Finance, HR/WPS, Workshop, Procurement, AI Agents, Automation, Organization, Security & Audit), RTL-safe Recharts rendering (`dir="ltr"` SVG isolation with RTL-aware tooltips), `React.lazy` route code-splitting per page, `Ctrl+K` global search, live compliance notifications bell, CSV exports across every data table, and PDF exports for invoices, rental contracts, and WPS payroll runs.

---

## Seeded Demo Accounts

When `APP_ENV` is `development` or `demo`, the Login page renders one-click Quick Demo Login buttons for all 5 personas:

| Role | Email | Password | Authorized Scope |
| --- | --- | --- | --- |
| Group CEO (Superadmin) | `tariq.almaktoum@alnoor.ae` | `Group123!` | All 3 companies (`ANPM`, `ANFL`, `ANAT`), all 7 branches |
| Group Finance Controller | `nadia.hassan@alnoor.ae` | `Finance123!` | `ANPM` & `ANFL`, all branches (`DXB-HQ`, `AUH-01`, `DXB-AQZ`, `AUH-MSF`, `AAN-01`) |
| Dubai Branch Manager | `khalid.alnuaimi@alnoor.ae` | `Dubai123!` | `ANPM` — strictly `DXB-HQ` only |
| Northern Emirates Supervisor | `reem.almansoori@alnoor.ae` | `Sharjah123!` | `ANAT` — `SHJ-IND` & `AJM-01` only |
| Compliance Auditor (Read-Only) | `omar.alketbi@alnoor.ae` | `Audit123!` | `ANPM` & `ANFL` read-only + Audit Trail |

---

## Setup & Run Commands

### 1. Docker Compose (Recommended)

```bash
# Build and start PostgreSQL, FastAPI backend (with Tesseract ara+eng + poppler), and React frontend
docker compose up -d --build postgres backend frontend

# Seed idempotent synthetic UAE operational data (safe to run multiple times)
docker exec mobilityos_backend python -m app.db.seed_demo_uae
```

- Frontend Workspace: `http://localhost:5173`
- Backend API & Swagger Docs: `http://localhost:8000/docs`
- Live Health Endpoint: `http://localhost:8000/api/v1/health/live`

### 2. Local Development & Tests

```bash
# Backend lint & test suite (requires test database on localhost:55432)
backend/.venv/bin/ruff check backend/app backend/tests
backend/.venv/bin/pytest -c backend/pyproject.toml backend

# Frontend typecheck, production build & Vitest suite
npm --prefix frontend run build
npm --prefix frontend test
```

---

## Automated Verification Results (Release 1.9)

- **Backend Lint (`ruff`)**: `All checks passed!`
- **Backend Pytest Suite**: `33 passed` across `test_auth_tenancy.py`, `test_security_audit_r161.py`, `test_release_16.py`, `test_release_17.py`, `test_release_18.py`, `test_release_19.py`, `test_free_deploy.py`, and module suites (auth, RBAC, multi-tenant/branch isolation, Tesseract OCR & fallback, PDF exports, rate-limit `APP_ENV` gating, branch-scoped audit filters, idempotent UAE seeding).
- **Frontend Production Build & Vitest**: `vite build` clean with per-route `React.lazy` chunks; `8 test files, 17 tests passed` (Quick Demo Login `APP_ENV` gating, English/Arabic RTL & LTR `<bdi>` persistence across all modules, RTL-safe Recharts, lazy routing, Documents OCR table & drawer, Toast & Global Search `Ctrl+K`, Security & Audit filters & detail panel).
- **Live Security Audit Matrix**: `227/227` probes passed (`152/152` RBAC, `26/26` company isolation, `36/36` branch isolation, `13/13` token/header hardening).

---

## Screenshots (`docs/screenshots/`)

Place captured screenshots at these paths for portfolio presentation (see [`docs/screenshots/README.md`](docs/screenshots/README.md)):

- **Executive Command Centre (English LTR)**: `docs/screenshots/command-centre-en.png`
- **Arabic RTL Navigation & Dashboard**: `docs/screenshots/command-centre-rtl-ar.png`
- **Document OCR Table & Extracted Fields Drawer**: `docs/screenshots/document-ocr-drawer.png`
- **AI Agents Structured Briefing Console**: `docs/screenshots/ai-agents-briefing.png`
- **Security & Audit Filters + Event Detail Drawer**: `docs/screenshots/security-audit-panel.png`
- **Available Rental Cars Catalog & SVG Cards**: `docs/screenshots/rentals-available-cars.png`
- **Vehicle Specs, 5% VAT Quote & 90-Day Calendar Drawer**: `docs/screenshots/car-detail-drawer.png`
- **Arabic RTL Available Rental Cars View**: `docs/screenshots/available-cars-arabic.png`
- **Customer Portal — Rent a Car & 5% VAT Quote**: `docs/screenshots/portal-cars.png`
- **Customer Portal — UAE Workshop Services**: `docs/screenshots/portal-services.png`
- **Customer Portal — Arabic RTL & Bilingual Assistant**: `docs/screenshots/portal-assistant-ar.png`
- **Admin Customer Desk — Inbox & Transcript**: `docs/screenshots/customer-desk.png`

---

## Customer portal and Customer Desk

MOBILITYOS UAE Release 2.2 adds a **token-isolated Customer Self-Service Portal** (`#/customer/login`, `#/portal`, `#/portal/cars`, `#/portal/services`, `#/portal/maintenance`, `#/portal/enquiries`) alongside the branch-scoped **Admin Customer Desk** (`#/customer-desk`). See [`docs/portal.md`](docs/portal.md) for the complete architecture, RBAC rules, rate limits, and automated weekly demo reset workflow.

- **Separate Identity & Tokens**: Portal customers sign in via `POST /api/v1/portal/login` with `aud="mobilityos-portal"` JWTs rejected (`401`) on all internal endpoints, while internal staff JWTs are rejected (`401`) on all authenticated `/api/v1/portal/*` endpoints.
- **Public Catalogues & Portal Bookings**: Unauthenticated `GET /api/v1/public/cars` and `GET /api/v1/public/services` expose safe fields only (`max-age=60`); authenticated customers compute live 5% UAE VAT quotes with add-ons (`gps`, `child_seat`, `extra_driver`, `full_insurance`), book workshop services with UAE plate validation, track **My Garage** Mulkiya & insurance expiry countdowns, and chat with the deterministic EN/AR assistant (`"Talk to a Human"` creates a Customer Desk enquiry with transcript).
- **Customer Desk Approvals**: Scoped staff review enquiries in `#/customer-desk`; rental approval creates a `reserved` `RentalContract` (re-checking overlap for `409` protection), service approval creates a `scheduled` `WorkshopJobCard` (nullable `vehicle_id` for external customer cars), and `NotificationBell` polls visible tabs every 15 seconds for live `"New enquiry from ..."` alerts.
- **Additional Backend Environment Variables** (set on Render only; no secrets in frontend build):
  - `CUSTOMER_PORTAL_ENABLED=true`
  - `DEMO_RESET_TOKEN` (protects `POST /api/v1/admin/demo/reset` via `X-Demo-Reset-Token`)
  - `PORTAL_WHATSAPP_NUMBER` (e.g. `971500000000`)
  - `ASSISTANT_LLM=false` (optional LLM enhancement flag; deterministic EN/AR engine works with zero API keys)

---

## Release 2.3 Additions (Polish, Tracking, Real Visuals, QA & AI Automation)

- **Public Car Showcase & Photo Attribution**: Landing page (`#/`) features **Admin** & **Customers** entry points plus 3 horizontally scrollable size-grouped car rows (`Compact Cars & Sedans`, `SUVs & Crossovers`, `Vans, Pickups & Luxury`) backed by verified CC-licensed WebP photography ([`frontend/public/cars/CREDITS.md`](frontend/public/cars/CREDITS.md)) with inline SVG fallbacks and reduced-motion pause controls.
- **Month-Grid Interactive Availability Calendar**: Interactive date-range picker (`VehicleAvailabilityCalendar`) blocking occupied rental, workshop, and Mulkiya-expiry spans on both Admin Rent-a-Car & Customer Portal booking drawers. Staff views show contract/renter details; Customer Portal views strip internal details.
- **Live Rental Return Tracker & Automated Overdue Scan**: `#/rentals?tab=tracker` monitors active, due-today, and overdue contracts with automatic `1.50x` daily late-fee estimation (`LATE_FEE_DAILY_MULTIPLIER`, `LATE_FEE_GRACE_HOURS`), bilingual EN/AR reminder generation, WhatsApp deep links, CSV export, and idempotent GitHub Actions cron trigger (`POST /api/v1/internal/automation/overdue-scan`, `X-Cron-Token` matching `CRON_TOKEN`).
- **Rich Customer Portal Dashboards**: `#/portal` includes live return countdowns + extension request submission, Upcoming & Past Rentals with Quick Rebook, 4-stage Workshop Service Tracker, My Garage Health Score & Renewal Calendar, 6-month AED spend chart, Loyalty Tier progress, Smart Recommendations, and Seasonal UAE Offers.
- **Transparent AI & Rule-Based Automation**: Adds the 7th **Rental Operations Agent**, Customer Desk **Rule-Based Enquiry Triage**, Display-Only **Dynamic Pricing Suggestions**, **Scikit-learn Predictive Maintenance** pending-approval job card drafts, **Admin Fleet Copilot** live DB Q&A, **Daily AI Briefing Card** (EN/AR) on Command Centre, and **Best Value for Your Dates** in Customer Portal.
- **Playwright Admin QA E2E Suite**: Run `npm --prefix frontend run e2e` against the local stack to sweep all 5 demo roles across all 15 admin modules with strict console/network/4xx-5xx assertions (see [`docs/qa-report.md`](docs/qa-report.md)).

---

## Release 2.4 Additions (Studio Car Imagery, Interactive Hero, Shared Categories & Portal Search)

- **Reproducible Studio Car Image Pipeline (`scripts/build_car_images.py`)**: Audited all 26 seeded models ([`docs/screenshots/car-images-before.png`](docs/screenshots/car-images-before.png)), replaced unusable police/ambulance/fire/taxi/rear photos using verified CC0/CC BY-SA Wikimedia Commons front 3/4 exteriors plus 3 studio AI illustrations (`carnival-hi-limo-8-seat`, `outlander-fleet-7-seat`, `patrol-safari-commercial`), removed backgrounds via offline-capable `rembg`, neutralized foreign license plates, and exported `800x480` dark-studio WebP cards (`< 55 KB`) + `1400px` transparent hero cutouts (`< 290 KB`) under `frontend/public/cars/`. Full credits & modification notices live in [`frontend/public/cars/CREDITS.md`](frontend/public/cars/CREDITS.md) and [`docs/screenshots/car-images-after.png`](docs/screenshots/car-images-after.png).
- **Opening Hero Showcase & Booking Search Strip**: Added category tabs (**Luxury**, **SUV**, **Economy** with live fleet counts), swipeable studio showcase (arrow buttons, drag/touch swipe, keyboard `ArrowLeft`/`ArrowRight`, dots), pointer/gyroscope 3D perspective tilt + volumetric sweep + floor reflection (`HeroPhotoTiltStage`), lazily code-split Three.js 3D stage behind `?hero=3d` (`HeroThreeStage`) with automatic no-WebGL/`prefers-reduced-motion` fallback, and a validated **Search Cars** bar passing `?category=...&start=...&end=...` through customer login to Portal Rent a Car.
- **Customer Portal Search & Shared Categories**: Unified `vehicleCategories.ts` + server-side `matches_category_filter` across Landing, Portal Rent a Car, Admin Available Cars, Fleet Cards, Car Drawers, and Portal Home Recommendations. Added sticky Rent-a-Car search with grouped typeahead (**Models**, **Brands**, **Categories**, **Emirates**), debouncing, keyboard navigation, match highlighting, last-5 `localStorage` recents, helpful empty state, daily/weekly/monthly rate cards with verified fact tick-lists, and deep-link Portal Assistant filtering (`"show me luxury cars"`). See [`docs/release-2.4-report.md`](docs/release-2.4-report.md).
