# MOBILITYOS UAE — Release 2.3 Admin QA Sweep & Fixes Report

**Scope:** Full interactive click-through audit and automated Playwright E2E verification across all 15 admin console modules, shell controls, and all 5 seeded demo RBAC accounts (`tariq.almaktoum@alnoor.ae`, `nadia.hassan@alnoor.ae`, `khalid.alnuaimi@alnoor.ae`, `reem.almansoori@alnoor.ae`, `omar.alketbi@alnoor.ae`).

---

## Automated E2E Coverage (`frontend/e2e/admin-smoke.e2e.ts`)

Command: `npm --prefix frontend run e2e` (`npx playwright test`, headless Chromium)

Each run attaches strict global listeners that fail immediately on:
- Unhandled `pageerror` exceptions
- Browser `console.error(...)` output
- Failed network requests (excluding intentional route-change `ERR_ABORTED`)
- Any HTTP response `>= 400`

### Verified Flows
1. **Group CEO (`tariq.almaktoum@alnoor.ae`)**:
   - Visits `/#/admin/login`, verifies Demo Accounts table visibility & show/hide password toggle, signs in via row credential click.
   - Toggles **EN -> العربية (`dir="rtl"`) -> EN (`dir="ltr"`)**.
   - Switches **Active Operating Company** and **Active Emirate Branch Scope** cleanly.
   - Opens **Global Search (`Ctrl+K`)**, queries `"DXB"`, and dismisses via `Escape`.
   - Opens **Notification Bell** and executes `"Mark all read"`.
   - Navigates via sidebar across all 15 routes (`/`, `/analytics`, `/organization`, `/crm`, `/fleet`, `/rentals`, `/finance`, `/workshop`, `/procurement`, `/hr`, `/customer-desk`, `/documents`, `/automation`, `/ai-agents`, `/audit`), switches Rentals (`Available Cars` / `Rental Tracker`), AI Agents (`Intelligence Suites`, `ML Models`, `Integrations`, `Autonomous Agents`), and Audit (`Security`, `Admin`, `Audit`) tabs, and opens/closes a Document detail drawer.
2. **Restricted Roles (`nadia.hassan@alnoor.ae`, `khalid.alnuaimi@alnoor.ae`, `reem.almansoori@alnoor.ae`, `omar.alketbi@alnoor.ae`)**:
   - Each role signs in and visits every sidebar module and sensitive tab.
   - Restricted modules render an accessible `AccessRestrictedCard` (`role="alert"`, `data-testid="access-restricted-banner"`) naming the missing RBAC permission without issuing unauthorized `403` API requests.

---

## Defects Discovered & Resolved During QA

| # | Area / File | Root Cause Found | Fix Implemented |
|---|---|---|---|
| 1 | **Company Switch Race Loop & Unexpected Session Clear** (`frontend/src/app/AuthContext.tsx`) | `fetchMe` lacked request sequence/abort protection and unconditionally wrote `setCompanyId(me.active_company_id)` and `setBranchId(me.active_branch_id)` inside `useEffect([accessToken, companyId, branchId, fetchMe])`. Rapid switching could return an out-of-order response and ping-pong state, triggering repeated `/auth/me` requests until hitting 429; any non-401 failure also called `clearSession()` and logged the user out. | Added `fetchSeqRef` + `AbortController` to cancel superseded `/auth/me` calls cleanly, only update `companyId`/`branchId` when normalized values differ, and restrict `clearSession()` strictly to `401`/`403` `ApiError` responses. |
| 2 | **CORS Header Stripping on Rate Limit / Preflight** (`backend/app/main.py`, `backend/app/core/rate_limit.py`) | `CORSMiddleware` was registered *before* `@app.middleware("http")` decorators, causing `rate_limit_middleware` to run outside `CORSMiddleware`. Any `429` response bypassed `CORSMiddleware`, omitting `Access-Control-Allow-Origin`; additionally, `OPTIONS` preflight requests consumed rate-limit quota and shared IP buckets starved distinct authenticated roles behind one host IP. | Re-ordered middleware registration so `CORSMiddleware` wraps outermost (preserving CORS headers on all status codes), exempted `OPTIONS` preflights from rate limiting, and scoped authenticated default rate-limit keys per actor token fingerprint while keeping per-endpoint & test override behavior intact. |
| 3 | **Unguarded Module Queries Firing `403` for Restricted Roles** (`frontend/src/features/*`, `AccessRestrictedCard.tsx`) | Multiple admin pages (`OrganizationPage`, `CustomerDeskPage`, `WorkshopPage`, `RentalsPage` (`/crm/customers` & `/fleet/vehicles`), `CrmPage`, `ProcurementPage`, `HrCompliancePage`, `FinancePage`, `AutomationPage` (`/orchestration/sagas`), `DocumentsPage`, `FleetPage`, `AiAgentsPage` (`/integrations/*`), `AuditTrailPage`, `IdentityPage`, and `AnalyticsWorkspacePage` hooks before early return) fired `useQuery` calls without checking `hasPermission(...)`. Notably, `operations_supervisor` (`reem.almansoori@alnoor.ae`) held `rentals:read` and `automation:read` without `crm:read` or `audit:read`, triggering silent `403` failures on Rentals and Automation. | Added explicit `hasPermission(...)` query `enabled` guards across all 14 admin modules and introduced the shared bilingual `<AccessRestrictedCard>` (`rbac.*` keys in `en.json`/`ar.json`) for clean UX when a role visits a restricted route or tab. |
| 4 | **Login Redirect Alias & Chunk Resilience** (`frontend/src/App.tsx`) | Direct navigation to `/#/login` fell through to the public landing page rather than `/#/admin/login`, and transient Vite dynamic import hiccups lacked retry handling. | Added `/login -> /admin/login` redirect route when unauthenticated and wrapped `React.lazy` imports with a single-retry `lazyRetry` helper. |
| 5 | **Sidebar Module Count Label** (`frontend/src/i18n/en.json`, `ar.json`) | Sidebar header read `"Enterprise Modules (12)"` despite 15 active navigation items. | Updated `nav.groupTitle` to `"Enterprise Modules (15)"` / `"وحدات المؤسسة (15)"`. |

---

## Final QA Verification Status

- Playwright E2E Admin Suite (`npm --prefix frontend run e2e`): **5 / 5 passed** across all 5 demo roles (`0` pageerrors, `0` console errors, `0` failed requests, `0` HTTP `>= 400` responses).
