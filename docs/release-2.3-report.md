# MOBILITYOS UAE — Release 2.3 Final Report

**Branch:** `release-2.3-polish`  
**Owner:** Muhammed Anshif KT  
**Scope:** End-to-end polish, real CC-licensed vehicle imagery, interactive availability calendars, live rental return tracking & overdue automation, full Playwright Admin QA sweep & fixes, richer Customer Portal dashboards, transparent AI/Scikit-learn automation, accessibility polish, and comprehensive automated verification.

---

## 1. Summary of Completed Parts (1 – 10)

| Part | Summary of Changes |
| --- | --- |
| **Part 1 — Unified Admin Login & Demo Table** (`64f2a86`) | Verified seeded demo account passwords (`Group123!`, `Finance123!`, `Dubai123!`, `Sharjah123!`, `Audit123!`). Added show/hide password eye toggle (`#admin-login-password`) and an interactive Demo Accounts table (`No.`, `Email`, `Password`, `Role`, `Copy`) in `LoginPage.tsx` gated on `demo_mode` or `development`/`demo`. Clicking any row fills both email/password visibly and submits standard `login(email, password)`. |
| **Part 2 — Landing Page Showcase Carousels** (`2fb8f4c`) | Simplified public landing top bar with **MOBILITYOS UAE** branding and **Admin** + **Customers** entry controls. Replaced single marquee with 3 size-grouped carousels (`Compact Cars & Sedans`, `SUVs & Crossovers`, `Vans, Pickups & Luxury`) supporting left/right buttons, touch swipe, pointer drag, `ArrowLeft`/`ArrowRight` keyboard navigation, reduced-motion drift toggle, deep-link card click -> `#/customer/login?car=<id>`, and a Photo Credits modal. |
| **Part 3 — Real WebP Vehicle Imagery & SVG Fallback** (`f551b79`) | Sourced all **26** seeded vehicle models from Wikimedia Commons verified free licenses (`1` CC0, `1` CC BY-SA 3.0, `24` CC BY-SA 4.0 — zero models omitted or synthetically generated). Converted to `<= 800px` WebP (`< 120 KB`) under `frontend/public/cars/`, recorded full attributions in [`frontend/public/cars/CREDITS.md`](../frontend/public/cars/CREDITS.md) and `carPhotoCredits.json`, and preserved inline SVG silhouettes in `VehicleIllustration.tsx` as instant fallback. |
| **Part 4 — Interactive Month-Grid Availability Calendar** (`b0d799a`) | Added `VehicleAvailabilityCalendar.tsx` (month grid with Prev/Next/Today controls, keyboard arrow traversal, status legend, clicked start->end quote update, and span blocking when crossing occupied days). Enforced role boundary cleanly: admin `/rentals/vehicles/{id}/availability-calendar` returns `renter_name` & `contract_number`, while `/portal/cars/{id}/calendar` strips both. |
| **Part 5 — Live Rental Tracker, Overdue Automation & Notification Bell** (`715b0f4`) | Added additive Alembic migration `f7a2b3c4d5e6_release_23_rental_tracker_and_automation.py` (`OverdueAlertEvent`, `UserNotificationRead`, tracker fields on `RentalContract`). Built idempotent `overdue_service.py` scanning `reminder_24h`, `due_today`, `overdue_1h`, `escalated_24h` stages, configurable late-fee estimation (`LATE_FEE_DAILY_MULTIPLIER=1.50`, `LATE_FEE_GRACE_HOURS=1`), EN/AR reminder & `wa.me` link generator, `/rentals/tracker` + CSV export + Extend/Note/Return controls, `POST /api/v1/internal/automation/overdue-scan` (`X-Cron-Token`), GitHub Actions cron `.github/workflows/overdue-scan.yml`, NotificationBell mark-read/mark-all-read, Command Centre Overdue KPI, and 5 relative-date `CNT-R23-*` contracts. |
| **Part 6 — Admin QA Sweep & Playwright E2E Suite** (`7ff098a`) | Created `frontend/playwright.config.ts` and `frontend/e2e/admin-smoke.e2e.ts` (`npm --prefix frontend run e2e`) testing all **5 seeded roles** across all **15 sidebar modules**, company/branch switchers, EN/AR RTL toggle, `Ctrl+K` search, NotificationBell, tabs, and drawers with strict fail-on-error assertions. Fixed 5 real bugs discovered during QA (see [`docs/qa-report.md`](qa-report.md)): `AuthContext` rapid-switch `fetchMe` abort/sequence ping-pong & non-401 logout, FastAPI `CORSMiddleware` ordering outside `rate_limit_middleware` (which stripped CORS headers on `429`) + `OPTIONS` preflight exemption & per-actor rate-limit bucketing, missing `hasPermission` guards on 14 admin pages + shared `<AccessRestrictedCard>`, `/login -> /admin/login` alias + `lazyRetry`, and `"Enterprise Modules (15)"` label. |
| **Part 7 — Richer Customer Portal Dashboards** (`91bc4b1`) | Created `backend/app/modules/portal/dashboard_service.py` (`GET /portal/dashboard`), `POST /portal/rentals/{enquiry_id}/extend-request` (with cross-customer 404 isolation & availability 409 check), `POST /portal/notifications/mark-all-read`, and idempotent rich `ENQ-R23-*` + multi-vehicle garage seed history for `layla.demo@example.ae`. Built Portal Home live active-rental return countdown + extension modal, Loyalty Tier (`Bronze -> Platinum`) progress bar, 6-month stacked AED spend chart in `RtlChartBox`, Upcoming/Past Rentals with `"Quick Rebook"`, Smart Recommended Cars, Seasonal Offers strip, 4-stage Workshop Service Tracker (`received -> inspecting -> in_progress -> ready`), My Garage Health Score & renewal progress meters + maintenance calendar, and Portal Notification Centre popover. |
| **Part 8 — Transparent AI & Automation** (`3cef7bd`) | Implemented zero-paid-API automation in `backend/app/modules/ai_agents/r23_ai_service.py` with honest provenance badges (`Rule-Based` / `ML Model (Scikit-learn on Synthetic Data)`) and mandatory human approvals on mutations: (a) 7th **Rental Operations Agent** (`rental_operations`) scanning overdue/due-soon rentals & queuing escalations, (b) Customer Desk **Rule-Based Enquiry Triage** (`GET /customer-desk/enquiries/triage`) with urgency scores & RBAC-aware **Apply Suggestion** button, (c) Display-Only **Dynamic Pricing Suggestions**, (d) **Predictive Maintenance** `RandomForestRegressor` scoring + pending-approval `ApprovalRequest` job card drafts (`workshop:write` guarded), (e) **Admin Fleet Copilot** live DB Q&A (`POST /ai/copilot`), (f) **Daily Operations AI Briefing Card** EN/AR on Command Centre (`GET /ai/daily-briefing`), and (g) Portal **"Best Value for Your Dates"** highlight on `/portal/cars`. |
| **Part 9 — Accessibility, Polish & Docs** (`d2a9d0b`) | Added global keyboard `:focus-visible` focus rings and `overflow-x: clip` in `frontend/src/index.css`, explicit `htmlFor`/`id` and `aria-label` attributes on portal forms/buttons, and updated `README.md` + `docs/screenshots/README.md` for Release 2.3. |
| **Part 10 — Tests, Security Probes & Final Report** | Added `backend/tests/test_release_23.py`, `frontend/src/features/__tests__/Release23Features.test.tsx`, and 15 Release 2.3 regression probes in `audit_suite.py`; fixed CSV tracker `Query(None)` forwarding bug, `slugify_model_name` arity in `dashboard_service.py`, `compute_estimated_late_fee` signature in `ai_agents`, and `enforce_permission(ctx, db, ...)` argument order in predictive maintenance draft endpoint. |

---

## 2. Decisions Made Without Owner Interruption

1. **Public Imagery Licensing**: All 26 seeded models were mapped cleanly to verified Wikimedia Commons photos under `CC0` (1), `CC BY-SA 3.0` (1), or `CC BY-SA 4.0` (24), converted offline to local `< 120 KB` `.webp` assets (`frontend/public/cars/`) with inline SVG silhouettes preserved in `VehicleIllustration.tsx` as immediate fallback rather than relying on external runtime image URLs.
2. **Playwright Navigation & Test Isolation**: Playwright admin E2E files are named `*.e2e.ts` in `frontend/e2e/` and excluded from `vitest` (`vite.config.ts`) so `npm test` (unit) and `npm run e2e` (live browser QA against Docker Compose) run cleanly without colliding.
3. **Human-Approval Governance Preserved**: Customer rental extension requests (`/portal/rentals/{id}/extend-request`), Predictive Maintenance job card drafts (`/ai/predictive-maintenance/draft-jobs`), and Rental Operations Agent escalations create `PortalEnquiryEvent` notifications or `ApprovalRequest` records rather than mutating contracts or workshop job cards autonomously.

---

## 3. Exact Verification Results (Latest Final Runs)

- **Backend Lint (`backend/.venv/bin/ruff check backend/app backend/tests`)**: `All checks passed!` (`0` errors).
- **Backend Test Suite (`backend/.venv/bin/pytest -c backend/pyproject.toml backend`)**: **`52 passed`** (`0` failed, `0` skipped, 4 library deprecation warnings in `39.17s`), covering all R1.6–R2.3 suites including `test_release_23.py` (4 comprehensive R2.3 test functions).
- **Frontend Build (`npm --prefix frontend run build`)**: Clean TypeScript (`tsc -b`) + Vite production bundle build (`dist/` with `React.lazy` chunks + `resolveViteBase` ready).
- **Frontend Unit Tests (`npm --prefix frontend test -- --run`)**: **`12 passed (12)` test files, `32 passed (32)` tests** (`0` failed, `0` skipped), including 4 new tests in `Release23Features.test.tsx`.
- **Playwright Admin E2E (`npm --prefix frontend run e2e`)**: **`5 passed`** (`55.6s`, headless Chromium against rebuilt Docker stack covering all 5 demo roles across all 15 admin modules, switchers, RTL, search, bells, tabs, and drawers with `0` console errors, `0` failed requests, `0` `>= 400` responses).
- **Live Security & RBAC Matrix (`audit_suite.py`)**: **`252 / 252 passed`** (`0` failed):
  - `TEST1_RBAC`: `152 / 152`
  - `TEST2_COMPANY`: `26 / 26`
  - `TEST3_BRANCH`: `36 / 36`
  - `TEST4_SECURITY`: `13 / 13`
  - `TEST5_PORTAL_R22`: `10 / 10`
  - `TEST6_RELEASE_23`: `15 / 15` (Portal vs Staff cross-token rejections across `/rentals/tracker`, `/ai/*`, `/customer-desk/enquiries/triage`, `/portal/dashboard`; unauthenticated cron rejection; branch-scoped `/rentals/tracker`; auditor write denials; calendar privacy stripping).
- **Double Seed Idempotency**: Running `python -m app.db.seed` twice and `python -m app.db.seed_demo_uae` on already-seeded Postgres returned `0` added rows without errors.

---

## 4. Environment Variable Guide (Render Backend vs Cloudflare Frontend vs GitHub Actions)

### Backend Web Service (Render — Secrets & Server Config Only)

| Variable | Recommended Value / Example | Purpose |
| --- | --- | --- |
| `APP_ENV` | `production` | Disables dev rate-limit test headers; sets production cookie/env posture |
| `DEMO_MODE` | `true` | Enables public demo credential table & one-click demo showcase safeguards |
| `DATABASE_URL` | `postgresql://...?sslmode=require` (Neon) | Auto-normalized by `config.py` to `postgresql+asyncpg://...?ssl=require` |
| `JWT_SECRET_KEY` | `<32+ char random secret>` | Signs staff (`aud=mobilityos-uae`) & portal (`aud=mobilityos-portal`) JWTs |
| `CORS_ORIGINS` | `["https://mobilityos-uae.anshif.workers.dev","https://anshif20022kt.github.io"]` | Allowed frontend origins |
| `CUSTOMER_PORTAL_ENABLED` | `true` | Enables Customer Portal endpoints |
| `DEMO_RESET_TOKEN` | `<random secret>` | Protects `POST /api/v1/admin/demo/reset` (`X-Demo-Reset-Token`) |
| `CRON_TOKEN` | `<random secret>` | Protects `POST /api/v1/internal/automation/overdue-scan` (`X-Cron-Token`) |
| `LATE_FEE_DAILY_MULTIPLIER` | `1.50` | Daily multiplier applied after grace hours on overdue rental calculation |
| `LATE_FEE_GRACE_HOURS` | `1` | Grace hours before late-fee calculation triggers |
| `PORTAL_WHATSAPP_NUMBER` | `971500000000` | UAE WhatsApp concierge deep-link number |
| `ASSISTANT_LLM` | `false` | Keeps deterministic EN/AR assistant active without paid LLM keys |

### Frontend Build (Cloudflare Workers / GitHub Pages — Public Build Vars Only)

| Variable | Value / Example | Purpose |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `https://<your-render-backend>.onrender.com/api/v1` | Target FastAPI API base URL (no secrets) |
| `VITE_SITE_URL` | `https://mobilityos-uae.anshif.workers.dev` | Canonical OG/meta site URL injected during Vite build |

### GitHub Repository Secrets (for Scheduled Workflows)
- `BACKEND_BASE_URL` (e.g. `https://<your-render-backend>.onrender.com`)
- `CRON_TOKEN` (must match `CRON_TOKEN` on Render for `.github/workflows/overdue-scan.yml`)
- `DEMO_RESET_TOKEN` (must match `DEMO_RESET_TOKEN` on Render for `.github/workflows/demo-reset.yml`)

---

## 5. Remaining Risks & Pre-Deploy Notes

1. **Docker `vite.config.ts` vs Production Static Serving**: Local Docker frontend serves Vite dev server (`npm run dev`), whereas production static bundles build via `npm run build` with `resolveViteBase` handling `/mobilityos-uae/` when configured. Verify `CORS_ORIGINS` on Render includes the exact production origin before promoting.
2. **Free-Tier Cold Starts & Cron Timeout**: On Render free tier, `.github/workflows/overdue-scan.yml` should allow a wakeup retry before invoking `POST /api/v1/internal/automation/overdue-scan` when the container has slept past 15 minutes.
3. **Portfolio Screenshots**: Actual PNG screenshots (`docs/screenshots/*.png`) are still manually captured placeholders listed in [`docs/screenshots/README.md`](screenshots/README.md).
4. **No Push / Deploy Executed**: Per safety instructions, all work remains committed locally on branch `release-2.3-polish` with zero remote pushes or live deployments.

---

## 6. Local Git Checkpoint History (`release-2.3-polish`)

Check `git log -n 12 --oneline` after Part 10 commit:
- Part 1: `64f2a86` — `r2.3 part 1: admin login demo table, password toggle and unified login`
- Part 2: `2fb8f4c` — `r2.3 part 2: three size-grouped car rows with scroll controls and reduced-motion drift`
- Part 3: `f551b79` — `r2.3 part 3: real vehicle WebP imagery, credits, and SVG fallbacks`
- Part 4: `b0d799a` — `r2.3 part 4: interactive month grid availability calendar for admin and portal`
- Part 5: `715b0f4` — `r2.3 part 5: rental tracker tab, overdue automation scan, and notifications`
- Part 6: `7ff098a` — `r2.3 part 6: admin qa fixes and playwright e2e suite`
- Part 7: `91bc4b1` — `r2.3 part 7: rich customer portal dashboards, trackers, garage health and loyalty`
- Part 8: `3cef7bd` — `r2.3 part 8: rental ops agent, desk triage, pricing, predictive maintenance, copilot and briefing`
- Part 9: `d2a9d0b` — `r2.3 part 9: accessibility, empty/error states, lazy loading and docs`
- Part 10: committed on `release-2.3-polish` as `"r2.3 part 10: release 2.3 tests, security audit regression probes and report"`
