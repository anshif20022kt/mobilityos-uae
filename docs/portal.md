# MobilityOS UAE — Customer Portal & Customer Desk (Release 2.2)

Release 2.2 introduces a standalone, token-isolated **Customer Self-Service Portal** (`#/customer/login`, `#/portal/*`) paired with the branch-scoped **Admin Customer Desk** (`#/customer-desk`) inside the enterprise workspace.

---

## 1. Security Architecture & Token Isolation

| Boundary | Mechanism | Enforcement |
| --- | --- | --- |
| **Separate Customer Identity** | `portal_customers` (`id`, `email`, `name`, `created_at`, `last_login_at`) | Never touches `users`, `roles`, or `user_company_roles` |
| **JWT Audience & Type** | `aud="mobilityos-portal"`, `type="portal_access"`, 12h expiry | `get_current_user` rejects portal tokens (`401`); `get_current_portal_customer` rejects internal JWTs (`401`) |
| **Owner Scoping** | All `/api/v1/portal/*` enquiry, notification & garage routes filter by `customer.id` | Cross-customer inspection/updates return `404` |
| **Demo Login Guard** | Syntactically valid fake emails normalized lowercase; zero emails sent | UI notice: `"Demo: any email works. Do not enter real personal data."` |
| **Spam & Abuse Caps** | Sliding-window rate limiter (`15/min` login/enquiries, `30/min` chat), honeypot (`website`), 5,000 customer cap, 20 open enquiries/customer, 30/IP/day | HTML tags/scripts stripped to plain text (`sanitize_plain_text`) and rendered as JSX text only |

---

## 2. Customer Portal Capabilities (`#/portal/*`)

- **Public Unauthenticated Catalogues (`/api/v1/public/cars`, `/api/v1/public/services`)**: Safe fields only (no VIN, odometer, internal costs, or PII) with `Cache-Control: public, max-age=60`.
- **Portal Home (`#/portal`)**: Quick links, live active enquiry cards, unread coordinator replies, and one-click UAE WhatsApp deep link configured via `PORTAL_WHATSAPP_NUMBER`.
- **Rent a Car (`#/portal/cars`)**: Live vehicle availability across 5 Emirates, 90-day calendar drawer, UAE add-ons (`gps` AED 25/day, `child_seat` AED 35/day, `extra_driver` AED 45/day, `full_insurance` AED 75/day), automatic **5% UAE VAT** quote calculation, and booking enquiry submission.
- **Car Services (`#/portal/services`)**: 10 seeded UAE workshop services (Oil & Filter, AC Recharge, RTA Pre-Inspection, Diagnostics, Battery, Ceramic Coating, Tyre Alignment, etc.) with UAE plate validation (`EMIRATE-CODE-NUMBER`, e.g., `DXB-A-48210`).
- **Maintenance Guide & My Garage (`#/portal/maintenance`)**: Bilingual UAE preventive care schedules (summer AC, tyres, RTA renewal) + personal vehicle garage tracking **Mulkiya** & **Insurance** renewal countdowns.
- **Bilingual Assistant (`PortalAssistantWidget`)**: Deterministic EN/AR intent classifier (`available_cars`, `services_prices`, `rental_documents`, `branch_locations`, `uae_maintenance`, `human_handoff`) with optional `ASSISTANT_LLM` extension hook and `"Talk to a Human"` handoff that creates a Customer Desk enquiry with full transcript.

---

## 3. Admin Customer Desk (`#/customer-desk`) & Analytics

- **RBAC & Branch Isolation (`portal:read`, `portal:manage`)**:
  - **Group Executive**: Full access across `ANPM`, `ANFL`, `ANAT`.
  - **Dubai Branch Manager (`khalid.alnuaimi@alnoor.ae`)**: Restricted strictly to `DXB-HQ`.
  - **Operations Supervisor (`reem.almansoori@alnoor.ae`)**: Restricted strictly to `SHJ-IND` & `AJM-01`, and can approve/manage **service & general** enquiries only (`403 PERMISSION_DENIED` on rental approvals).
  - **Finance Controller / Compliance Auditor**: Read-only + scoped CSV export (`portal:read`).
- **Approve Workflows**:
  - Rental enquiry approval re-runs availability overlap checks (`409 VEHICLE_DATE_OVERLAP` if booked concurrently) and creates a **`reserved` `RentalContract`**.
  - Service enquiry approval creates a **`scheduled` `WorkshopJobCard`** (supporting external customer cars via nullable `workshop_job_cards.vehicle_id`).
- **Live Alerts & KPIs**: `NotificationBell` polls every 15s (when tab is visible), firing a toast `"New enquiry from <name>"`, while Executive Command Centre displays `Open Enquiries` + avg response hours and CRM Analytics shows the `Submitted → Approved → Contract / Booked` funnel.

---

## 4. Environment Variables & Weekly Reset

- **Render (Backend Web Service)**:
  - `CUSTOMER_PORTAL_ENABLED=true`
  - `PORTAL_WHATSAPP_NUMBER=971500000000`
  - `ASSISTANT_LLM=false`
  - `DEMO_RESET_TOKEN=<strong-random-secret>`
- **Cloudflare Workers / GitHub Pages (Frontend Static Build)**:
  - `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api/v1` (no demo-reset secrets exposed client-side)
- **Weekly Hygiene (`.github/workflows/weekly-demo-reset.yml`)**: Calls `POST /api/v1/admin/demo/reset` with `X-Demo-Reset-Token` every Sunday at `03:00 UTC` (configurable in repo secrets/variables) to prune customer portal records older than 7 days and re-run idempotent seeds.
