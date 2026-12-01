# MOBILITYOS UAE — Enterprise Architecture & Release 1 Blueprint

## A. Product Architecture

**MOBILITYOS UAE** is a multi-company, multi-branch enterprise automotive ERP, CRM, and AI operations platform engineered for a fictional UAE automotive group (**Al Noor Mobility Group PJSC**) operating across **Dubai, Abu Dhabi, Sharjah, Ajman, and Al Ain**.

### Operating Group Structure (UAE Demo Tenant Hierarchy)
- **Holding Group**: Al Noor Mobility Group PJSC (`ANMG`) — AED primary currency, 5% UAE VAT configurable
  1. **Al Noor Prestige Motors LLC** (`ANPM`) — Daily/monthly luxury & corporate car rentals
     - `DXB-HQ`: Dubai Marina & Business Bay Flagship (Dubai)
     - `AUH-01`: Abu Dhabi Corniche Corporate Hub (Abu Dhabi)
  2. **Al Noor Fleet & Leasing LLC** (`ANFL`) — Long-term leasing & corporate fleet management
     - `DXB-AQZ`: Al Quoz Industrial Fleet Depot (Dubai)
     - `AUH-MSF`: Mussafah Logistics & Fleet Centre (Abu Dhabi)
     - `AAN-01`: Al Ain Oasis Operations (Al Ain)
  3. **Al Noor Autocare & Trading LLC** (`ANAT`) — Maintenance workshops, parts & vehicle trading
     - `SHJ-IND`: Sharjah Industrial Workshop (Sharjah)
     - `AJM-01`: Ajman Service & Pre-Owned Hub (Ajman)

### Twelve Core Business Modules & Release Phasing
1. **Executive Command Centre** *(R1 Foundation -> R2-R5 Live KPIs)*
2. **CRM and Customer Intelligence** *(R2)*
3. **Fleet and Asset Management** *(R2)*
4. **Rental and Contract Management** *(R2)*
5. **Finance and Accounting** *(R2 Odoo-backed + R5 UAE E-Invoicing Sandbox)*
6. **Maintenance and Workshop Management** *(R3)*
7. **Procurement and Supplier Management** *(R3)*
8. **HR and Workforce Management** *(R1 Identity/Departments/Employees -> R3 Rosters)*
9. **Intelligent Document Processing** *(R3 Storage -> R4 OCR & MongoDB)*
10. **Workflow Automation Centre** *(R3 n8n & Approval Engine)*
11. **AI Business Intelligence and AI Agents** *(R4 LangChain/LangGraph/pgvector/ML)*
12. **Administration, Security and Audit Management** *(R1 Foundation -> R5 Hardening)*

---

## B. Technical Architecture

### System-of-Record & Integration Boundaries
A core architectural principle of MOBILITYOS UAE is **zero duplication of ERP accounting ledgers**:

| Domain | System of Record | Notes & Boundaries |
|---|---|---|
| Identity, RBAC, Tenancy, Audit Logs | **PostgreSQL (App DB)** | Authoritative for JWT auth, company/branch scoping, permissions, and immutable audit trails. |
| Fleet Ops, Rentals, CRM, Maintenance, Approvals | **PostgreSQL (App DB)** | Operational workflows, status transitions, SLA tracking, and approval queues. |
| GL, AR/AP, VAT Postings, Fixed Asset Accounting | **Odoo Community (R2)** | App DB stores only lightweight external IDs (`odoo_partner_id`, `odoo_move_id`, `sync_status`) and read projections. |
| Unstructured OCR Trees, Webhook Payloads, Telematics | **MongoDB (R3/R4)** | High-volume raw ingestion documents linked via `correlation_id` to PostgreSQL metadata. |
| Vector Embeddings & Semantic Search | **pgvector on PostgreSQL (R4)** | Tenant-scoped embeddings (`company_id` filter mandatory on every query). |
| Workflow Orchestration | **n8n (R3)** | Event-driven automations interacting with FastAPI via HMAC-signed webhooks and scoped service tokens. |
| AI Agents & ML | **LangChain / LangGraph / Scikit-learn (R4)** | Agents invoke permission-checked FastAPI internal tools only; financial/stateful actions create human approval requests. |

### Release 1 Stack
- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, TanStack Query, Recharts, Lucide Icons
- **Backend**: Python 3.13, FastAPI, Pydantic v2, SQLAlchemy 2.0 (async `asyncpg`), Alembic, PyJWT, Argon2/Bcrypt (`pwdlib`)
- **Database**: PostgreSQL 14+ (UUID primary keys, strict foreign keys, composite tenant indexes)
- **Containerization**: Docker & Docker Compose (Postgres, Backend, Frontend)

---

## C. Recommended Folder Structure

```text
MOBILITYOS-UAE/
├── .env.example
├── .gitignore
├── docker-compose.yml
├── README.md
├── docs/
│   ├── architecture.md
│   └── setup.md
├── backend/
│   ├── Dockerfile
│   ├── pyproject.toml
│   ├── alembic.ini
│   ├── alembic/
│   │   ├── env.py
│   │   └── versions/
│   ├── app/
│   │   ├── main.py
│   │   ├── core/
│   │   │   ├── config.py
│   │   │   ├── logging.py
│   │   │   ├── security.py
│   │   │   ├── exceptions.py
│   │   │   └── tenancy.py
│   │   ├── db/
│   │   │   ├── base.py
│   │   │   ├── session.py
│   │   │   └── seed.py
│   │   ├── models/
│   │   │   ├── organization.py   # Company, Branch, Department
│   │   │   ├── identity.py       # User, Role, Permission, RolePermission, UserCompanyRole, UserBranchAccess
│   │   │   ├── audit.py          # AuditLog
│   │   │   └── module_registry.py# PlatformModule metadata & KPI readiness
│   │   ├── schemas/
│   │   ├── repositories/
│   │   ├── services/
│   │   └── api/
│   │       ├── deps.py
│   │       └── v1/
│   │           ├── router.py
│   │           ├── health.py
│   │           ├── auth.py
│   │           ├── organization.py
│   │           ├── users.py
│   │           ├── roles.py
│   │           ├── audit.py
│   │           └── dashboard.py
│   └── tests/
│       ├── conftest.py
│       ├── test_health.py
│       ├── test_auth_tenancy.py
│       ├── test_organization.py
│       └── test_audit.py
└── frontend/
    ├── Dockerfile
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── tailwind.config.js
    └── src/
        ├── app/                  # Router, Auth/Tenant providers
        ├── lib/                  # Typed API client, formatters (AED, dates)
        ├── components/           # Enterprise shell, tables, badges, modals
        ├── features/             # Auth, Command Centre, Organization, IAM & Audit
        └── types/
```

---

## D. Database Architecture & Initial ER Design (Release 1)

```mermaid
erDiagram
    companies ||--o{ branches : owns
    companies ||--o{ departments : defines
    companies ||--o{ user_company_roles : grants
    companies ||--o{ audit_logs : scopes

    branches ||--o{ departments : hosts
    branches ||--o{ user_branch_access : restricts
    branches ||--o{ audit_logs : logs

    users ||--o{ user_company_roles : holds
    users ||--o{ user_branch_access : scoped_to
    users ||--o{ refresh_tokens : authenticates
    users ||--o{ audit_logs : performs

    roles ||--o{ role_permissions : maps
    permissions ||--o{ role_permissions : granted_by
    roles ||--o{ user_company_roles : assigned_via
```

### Core Tables (Release 1)
1. `companies`: `id`, `code`, `name`, `legal_name_ar`, `trade_license_no`, `trn` (15-digit UAE VAT TRN), `emirate`, `currency` (`AED`), `vat_rate`, `is_active`, `created_at`, `updated_at`
2. `branches`: `id`, `company_id` (FK), `code`, `name`, `emirate` (`Dubai|Abu Dhabi|Sharjah|Ajman|Al Ain`), `address`, `phone`, `manager_name`, `is_headquarters`, `is_active`, `created_at`, `updated_at`
3. `departments`: `id`, `company_id` (FK), `branch_id` (nullable FK), `code`, `name`, `cost_center_code`, `is_active`
4. `users`: `id`, `email`, `full_name`, `job_title`, `employee_code`, `phone`, `hashed_password`, `is_superadmin`, `is_active`, `last_login_at`, `created_at`, `updated_at`
5. `roles`: `id`, `code`, `name`, `description`, `hierarchy_level`, `is_system`
6. `permissions`: `id`, `code` (e.g. `organization:read`, `users:write`, `audit:read`), `module`, `description`
7. `role_permissions`: `role_id` (FK), `permission_id` (FK)
8. `user_company_roles`: `id`, `user_id` (FK), `company_id` (FK), `role_id` (FK), `department_id` (nullable FK), `scope_all_branches` (bool), `is_default` (bool), `is_active` (bool)
9. `user_branch_access`: `id`, `user_id` (FK), `company_id` (FK), `branch_id` (FK)
10. `refresh_tokens`: `id`, `user_id` (FK), `token_jti`, `expires_at`, `revoked_at`, `created_at`
11. `audit_logs`: `id`, `company_id` (nullable FK), `branch_id` (nullable FK), `actor_user_id` (nullable FK), `actor_email`, `action`, `resource_type`, `resource_id`, `status`, `request_id`, `ip_address`, `user_agent`, `before_state` (JSONB), `after_state` (JSONB), `created_at`

---

## E. Multi-Company & Branch Data Model

- **Company Isolation**: Every operational query filters by `ctx.company_id`, derived from the validated `X-Company-Id` header (or token default) verified against `user_company_roles`. Cross-company access without an explicit `user_company_roles` assignment (or `is_superadmin`) returns `403 Forbidden`.
- **Branch Scoping**:
  - If `user_company_roles.scope_all_branches` is `true` (e.g., Group CFO, Company GM), the user can query all branches of that company or filter by a specific `X-Branch-Id`.
  - If `scope_all_branches` is `false` (e.g., Sharjah Workshop Manager, Dubai Branch Supervisor), `ctx.allowed_branch_ids` is enforced on every branch-scoped query, and passing an unauthorized `X-Branch-Id` returns `403 Forbidden`.
- **Role Hierarchy**:
  - `100` `group_executive`: Group CEO/Executive across assigned companies
  - `80` `company_admin`: Company Managing Director / IT Admin
  - `60` `branch_manager`: Branch Manager (scoped to assigned Emirate branches)
  - `50` `finance_controller`: Finance & VAT Compliance Lead
  - `40` `operations_supervisor`: Fleet / Rental / Workshop Supervisor
  - `20` `crm_specialist`: Corporate Sales & Account Executive
  - `10` `auditor_readonly`: Internal / External Compliance Auditor (read-only + audit log access)

---

## F. API Architecture

Base Prefix: `/api/v1`

- **Authentication & Context**:
  - `POST /auth/login` — Email/password authentication returning access + refresh tokens and available company/branch scopes
  - `POST /auth/refresh` — Rotate refresh token
  - `POST /auth/logout` — Revoke refresh token & emit audit log
  - `GET /auth/me` — Current user profile, active company/branch context, effective permissions, accessible companies & branches
- **Health & Observability**:
  - `GET /health/live` — Liveness probe
  - `GET /health/ready` — Readiness probe (executes `SELECT 1` against PostgreSQL)
- **Executive Command Centre (R1 Live Operational Foundation)**:
  - `GET /dashboard/summary` — Live tenant-isolated KPIs (active branches across Emirates, active workforce/users, recent security/audit events, company VAT/licence readiness, 12-module rollout status)
- **Organization & Tenancy**:
  - `GET /companies` / `POST /companies` / `PATCH /companies/{id}`
  - `GET /branches` / `POST /branches` / `PATCH /branches/{id}`
  - `GET /departments` / `POST /departments`
- **Identity, RBAC & Audit**:
  - `GET /users` / `POST /users` / `PATCH /users/{id}`
  - `GET /roles` — Roles & permission matrix
  - `GET /audit-logs` — Searchable, paginated, filterable audit trail scoped by `company_id` & `branch_id`

Standardized error envelope:
```json
{
  "error": {
    "code": "TENANT_ACCESS_DENIED",
    "message": "User does not have access to branch AUH-01",
    "request_id": "req_01J..."
  }
}
```

---

## G. Release 1 Implementation Plan

1. **Workspace & Infra Scaffolding**: Git init, `.env.example`, `docker-compose.yml`, backend & frontend Dockerfiles, `docs/architecture.md`.
2. **Backend Core & Database**: Async SQLAlchemy engine, Alembic async migrations, multi-company/branch ORM models, JWT + Argon2/Bcrypt security, `TenantContext` dependency, permission enforcement, structured JSON logging with `X-Request-ID`, audit service.
3. **Seed Data & APIs**: Realistic UAE seed script (Al Noor Mobility Group PJSC, 3 companies, 7 branches across all 5 Emirates, departments, 7 roles, demo users per persona) + all R1 endpoints.
4. **Automated Backend Tests**: `pytest` suite covering health checks, auth/JWT rotation, cross-company isolation (403 enforcement), branch-scope enforcement, CRUD + validation, and audit logging.
5. **Enterprise Frontend**: Dark navy & charcoal SaaS UI with login, company/branch switcher in header, role-aware sidebar for all 12 modules (R1 active modules live, R2-R5 roadmap badges clearly indicated without fake data), Executive Command Centre, Organization & Emirates Branch Directory, IAM & Roles Matrix, and Audit Trail Explorer.
6. **End-to-End Verification & Git Milestones**: Run PostgreSQL migrations, seed DB, execute `pytest`, build & verify Vite TypeScript frontend, verify live API responses, and commit clean milestones.

---

## H. Initial Development & Testing Strategy

- **Database Migrations**: All schema changes via Alembic (`alembic upgrade head`); zero `create_all()` shortcuts in production code.
- **Test Isolation**: Integration tests run against a real PostgreSQL test database (`mobilityos_uae_test`) with per-test transaction rollback or clean schema isolation.
- **Security Test Cases (Mandatory in R1)**:
  - Unauthenticated requests rejected (`401`).
  - Cross-company header injection rejected (`403`).
  - Branch-restricted user requesting sibling branch data rejected (`403`).
  - Read-only auditor attempting mutation rejected (`403`).
  - Audit log entries verified for login, failed access, and mutations.
- **Frontend Verification**: Strict TypeScript (`tsc --noEmit`), Vite production build, and live API connectivity verification.
