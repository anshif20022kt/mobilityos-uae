import asyncio
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_password
from app.db.seed_operations import seed_enterprise_operations
from app.db.seed_portal import seed_portal_records
from app.db.session import AsyncSessionLocal
from app.models.identity import (
    Permission,
    Role,
    RolePermission,
    User,
    UserBranchAccess,
    UserCompanyRole,
)
from app.models.organization import Branch, Company, Department

PERMISSIONS_CATALOG: list[tuple[str, str, str]] = [
    ("dashboard:read", "executive", "View Executive Command Centre metrics"),
    ("companies:read", "organization", "View operating companies"),
    ("companies:write", "organization", "Create and update operating companies"),
    ("branches:read", "organization", "View Emirate branches"),
    ("branches:write", "organization", "Create and update Emirate branches"),
    ("departments:read", "organization", "View company departments"),
    ("departments:write", "organization", "Create departments"),
    ("users:read", "identity", "View company users and branch scopes"),
    ("users:write", "identity", "Provision and update users and role assignments"),
    ("roles:read", "identity", "View RBAC roles and permission matrix"),
    ("audit:read", "security", "View security and compliance audit trail"),
    ("analytics:read", "analytics", "View Enterprise Analytics & Business Intelligence"),
    ("analytics:export", "analytics", "Export analytics datasets as CSV"),
    ("crm:read", "crm", "View CRM customers, opportunities, and interactions"),
    ("crm:write", "crm", "Create and update CRM customers and opportunities"),
    ("fleet:read", "fleet", "View fleet vehicles, telematics, and incidents"),
    ("fleet:write", "fleet", "Manage fleet registry, transfers, and incidents"),
    ("rentals:read", "rentals", "View rental reservations and contracts"),
    ("rentals:write", "rentals", "Create, extend, handover, and return rental contracts"),
    ("finance:read", "finance", "View invoices, payments, VAT, and Odoo sync state"),
    ("finance:write", "finance", "Issue invoices, record payments, and reconcile bank items"),
    ("workshop:read", "workshop", "View workshop job cards and maintenance schedules"),
    ("workshop:write", "workshop", "Create and complete workshop job cards and QA"),
    ("procurement:read", "procurement", "View suppliers, parts, and purchase orders"),
    ("procurement:write", "procurement", "Onboard suppliers and create purchase requisitions/POs"),
    ("procurement:approve", "procurement", "Approve purchase orders above threshold"),
    ("hr:read", "hr", "View employee records, attendance, leave, and UAE compliance"),
    ("hr:write", "hr", "Manage employees, leaves, and UAE WPS payroll preparation"),
    ("documents:read", "documents", "View uploaded documents and OCR extraction results"),
    ("documents:write", "documents", "Upload and extract documents via OCR"),
    ("documents:verify", "documents", "Verify or flag OCR extracted documents"),
    ("automation:read", "automation", "View n8n workflows, executions, and approval queues"),
    ("automation:write", "automation", "Trigger workflows and retry failed executions"),
    ("automation:approve", "automation", "Approve or reject pending human-in-the-loop items"),
    ("ai:read", "ai_agents", "View AI agent run history and RAG knowledge"),
    ("ai:execute", "ai_agents", "Invoke AI agents and generate ML predictions"),
    ("integrations:read", "integrations", "View Odoo, SAP, n8n, and provider connectors"),
    ("integrations:write", "integrations", "Test and configure external enterprise connectors"),
    ("portal:read", "portal", "View Customer Portal enquiries and chat transcripts in Customer Desk"),
    ("portal:manage", "portal", "Approve, decline, assign, reply to, and complete portal enquiries"),
]

ROLES_CATALOG: list[tuple[str, str, str, int, list[str]]] = [
    (
        "group_executive",
        "Group Executive",
        "Full executive governance across assigned group companies and branches",
        100,
        [p[0] for p in PERMISSIONS_CATALOG],
    ),
    (
        "company_admin",
        "Company Administrator",
        "Managing director and system administrator within a legal entity",
        80,
        [p[0] for p in PERMISSIONS_CATALOG],
    ),
    (
        "branch_manager",
        "Branch Manager",
        "Emirate branch manager with operational and workforce oversight",
        60,
        [
            "dashboard:read",
            "companies:read",
            "branches:read",
            "departments:read",
            "departments:write",
            "users:read",
            "roles:read",
            "audit:read",
            "analytics:read",
            "analytics:export",
            "crm:read",
            "crm:write",
            "fleet:read",
            "fleet:write",
            "rentals:read",
            "rentals:write",
            "finance:read",
            "workshop:read",
            "workshop:write",
            "procurement:read",
            "procurement:write",
            "procurement:approve",
            "hr:read",
            "documents:read",
            "documents:write",
            "documents:verify",
            "automation:read",
            "automation:approve",
            "ai:read",
            "ai:execute",
            "integrations:read",
            "portal:read",
            "portal:manage",
        ],
    ),
    (
        "finance_controller",
        "Finance Controller",
        "VAT compliance, corporate accounting oversight, and audit review",
        50,
        [
            "dashboard:read",
            "companies:read",
            "branches:read",
            "departments:read",
            "users:read",
            "roles:read",
            "audit:read",
            "analytics:read",
            "analytics:export",
            "crm:read",
            "fleet:read",
            "rentals:read",
            "finance:read",
            "finance:write",
            "procurement:read",
            "procurement:approve",
            "hr:read",
            "hr:write",
            "documents:read",
            "documents:verify",
            "automation:read",
            "automation:approve",
            "ai:read",
            "ai:execute",
            "integrations:read",
            "portal:read",
        ],
    ),
    (
        "operations_supervisor",
        "Operations Supervisor",
        "Fleet, rental, and workshop supervisor scoped to assigned branches",
        40,
        [
            "dashboard:read",
            "companies:read",
            "branches:read",
            "departments:read",
            "roles:read",
            "analytics:read",
            "fleet:read",
            "fleet:write",
            "rentals:read",
            "rentals:write",
            "workshop:read",
            "workshop:write",
            "procurement:read",
            "procurement:write",
            "hr:read",
            "documents:read",
            "documents:write",
            "automation:read",
            "ai:read",
            "ai:execute",
            "portal:read",
            "portal:manage",
        ],
    ),
    (
        "crm_specialist",
        "CRM Account Specialist",
        "Corporate client executive scoped to assigned branches",
        20,
        [
            "dashboard:read",
            "companies:read",
            "branches:read",
            "departments:read",
            "analytics:read",
            "crm:read",
            "crm:write",
            "fleet:read",
            "rentals:read",
            "rentals:write",
            "documents:read",
            "documents:write",
            "ai:read",
            "ai:execute",
        ],
    ),
    (
        "auditor_readonly",
        "Compliance Auditor",
        "Read-only compliance and security reviewer with full audit log visibility",
        10,
        [
            "dashboard:read",
            "companies:read",
            "branches:read",
            "departments:read",
            "users:read",
            "roles:read",
            "audit:read",
            "analytics:read",
            "analytics:export",
            "crm:read",
            "fleet:read",
            "rentals:read",
            "finance:read",
            "workshop:read",
            "procurement:read",
            "hr:read",
            "documents:read",
            "automation:read",
            "ai:read",
            "integrations:read",
            "portal:read",
        ],
    ),
]


async def seed_database(db: AsyncSession) -> None:
    """Idempotently populate UAE companies, branches across 5 Emirates, RBAC, and demo users."""
    perm_map: dict[str, Permission] = {}
    for code, module, description in PERMISSIONS_CATALOG:
        perm = await db.scalar(select(Permission).where(Permission.code == code))
        if perm is None:
            perm = Permission(code=code, module=module, description=description)
            db.add(perm)
            await db.flush()
        perm_map[code] = perm

    role_map: dict[str, Role] = {}
    for code, name, description, level, perm_codes in ROLES_CATALOG:
        role = await db.scalar(select(Role).where(Role.code == code))
        if role is None:
            role = Role(
                code=code,
                name=name,
                description=description,
                hierarchy_level=level,
                is_system=True,
            )
            db.add(role)
            await db.flush()
        role_map[code] = role

        existing_rp = (
            await db.scalars(select(RolePermission).where(RolePermission.role_id == role.id))
        ).all()
        existing_perm_ids = {rp.permission_id for rp in existing_rp}
        for p_code in perm_codes:
            p = perm_map[p_code]
            if p.id not in existing_perm_ids:
                db.add(RolePermission(role_id=role.id, permission_id=p.id))
    await db.flush()

    companies_spec = [
        {
            "code": "ANPM",
            "name": "Al Noor Prestige Motors LLC",
            "legal_name_ar": "شركة النور بريستيج للسيارات ذ.م.م",
            "trade_license_no": "CN-2481903",
            "trn": "100482910400003",
            "emirate": "Dubai",
            "currency": "AED",
            "vat_rate": Decimal("5.00"),
            "branches": [
                {
                    "code": "DXB-HQ",
                    "name": "Dubai Marina & Business Bay Flagship",
                    "emirate": "Dubai",
                    "address": "Bay Square Building 4, Business Bay, Dubai, UAE",
                    "phone": "+971 4 512 8800",
                    "manager_name": "Khalid Al Nuaimi",
                    "is_headquarters": True,
                },
                {
                    "code": "AUH-01",
                    "name": "Abu Dhabi Corniche Corporate Hub",
                    "emirate": "Abu Dhabi",
                    "address": "Nation Towers Plaza, Corniche Road, Abu Dhabi, UAE",
                    "phone": "+971 2 644 1920",
                    "manager_name": "Sultan Al Dhaheri",
                    "is_headquarters": False,
                },
            ],
            "departments": [
                ("EXEC", "Executive Management", "CC-100", "DXB-HQ"),
                ("RENT", "Prestige Rentals & Chauffeur", "CC-210", "DXB-HQ"),
                ("CORP", "Corporate Accounts & VIP Desk", "CC-220", "AUH-01"),
                ("FIN", "Finance & VAT Compliance", "CC-300", "DXB-HQ"),
            ],
        },
        {
            "code": "ANFL",
            "name": "Al Noor Fleet & Leasing LLC",
            "legal_name_ar": "شركة النور للأسطول والتأجير ذ.م.م",
            "trade_license_no": "CN-3194022",
            "trn": "100593820100003",
            "emirate": "Abu Dhabi",
            "currency": "AED",
            "vat_rate": Decimal("5.00"),
            "branches": [
                {
                    "code": "DXB-AQZ",
                    "name": "Al Quoz Industrial Fleet Depot",
                    "emirate": "Dubai",
                    "address": "Al Quoz Industrial Area 3, Street 18, Dubai, UAE",
                    "phone": "+971 4 347 9100",
                    "manager_name": "Faisal Al Suwaidi",
                    "is_headquarters": False,
                },
                {
                    "code": "AUH-MSF",
                    "name": "Mussafah Logistics & Fleet Centre",
                    "emirate": "Abu Dhabi",
                    "address": "Mussafah M-14, Plot 42, Abu Dhabi, UAE",
                    "phone": "+971 2 554 7710",
                    "manager_name": "Mariam Al Mazrouei",
                    "is_headquarters": True,
                },
                {
                    "code": "AAN-01",
                    "name": "Al Ain Oasis Operations",
                    "emirate": "Al Ain",
                    "address": "Sanaiya Industrial Zone, Al Ain, Abu Dhabi, UAE",
                    "phone": "+971 3 721 4400",
                    "manager_name": "Hamdan Al Neyadi",
                    "is_headquarters": False,
                },
            ],
            "departments": [
                ("LEAS", "Long-Term Corporate Leasing", "CC-410", "AUH-MSF"),
                ("TELE", "Fleet Telemetry & Dispatch", "CC-420", "DXB-AQZ"),
                ("AANOPS", "Al Ain Regional Operations", "CC-430", "AAN-01"),
            ],
        },
        {
            "code": "ANAT",
            "name": "Al Noor Autocare & Trading LLC",
            "legal_name_ar": "شركة النور للعناية بالسيارات والتجارة ذ.م.م",
            "trade_license_no": "SHJ-884120",
            "trn": "100712049500003",
            "emirate": "Sharjah",
            "currency": "AED",
            "vat_rate": Decimal("5.00"),
            "branches": [
                {
                    "code": "SHJ-IND",
                    "name": "Sharjah Industrial Service Complex",
                    "emirate": "Sharjah",
                    "address": "Industrial Area 6, Al Wahda Ext, Sharjah, UAE",
                    "phone": "+971 6 533 6200",
                    "manager_name": "Reem Al Mansoori",
                    "is_headquarters": True,
                },
                {
                    "code": "AJM-01",
                    "name": "Ajman Service & Remarketing Hub",
                    "emirate": "Ajman",
                    "address": "Al Jurf Industrial Area 2, Ajman, UAE",
                    "phone": "+971 6 743 5180",
                    "manager_name": "Rashid Al Nuaimi",
                    "is_headquarters": False,
                },
            ],
            "departments": [
                ("WKSHP", "Central Workshop & Diagnostics", "CC-510", "SHJ-IND"),
                ("PROC", "Parts Procurement & Inventory", "CC-520", "SHJ-IND"),
                ("REMKT", "Pre-Owned Vehicle Remarketing", "CC-530", "AJM-01"),
            ],
        },
    ]

    company_map: dict[str, Company] = {}
    branch_map: dict[str, Branch] = {}
    dept_map: dict[tuple[str, str], Department] = {}

    for c_spec in companies_spec:
        company = await db.scalar(select(Company).where(Company.code == c_spec["code"]))
        if company is None:
            company = Company(
                code=c_spec["code"],
                name=c_spec["name"],
                legal_name_ar=c_spec["legal_name_ar"],
                trade_license_no=c_spec["trade_license_no"],
                trn=c_spec["trn"],
                emirate=c_spec["emirate"],
                currency=c_spec["currency"],
                vat_rate=c_spec["vat_rate"],
            )
            db.add(company)
            await db.flush()
        company_map[c_spec["code"]] = company

        for b_spec in c_spec["branches"]:
            branch = await db.scalar(
                select(Branch).where(Branch.company_id == company.id, Branch.code == b_spec["code"])
            )
            if branch is None:
                branch = Branch(company_id=company.id, **b_spec)
                db.add(branch)
                await db.flush()
            branch_map[b_spec["code"]] = branch

        for d_code, d_name, cc, b_code in c_spec["departments"]:
            dept = await db.scalar(
                select(Department).where(
                    Department.company_id == company.id, Department.code == d_code
                )
            )
            if dept is None:
                dept = Department(
                    company_id=company.id,
                    branch_id=branch_map[b_code].id if b_code in branch_map else None,
                    code=d_code,
                    name=d_name,
                    cost_center_code=cc,
                )
                db.add(dept)
                await db.flush()
            dept_map[(c_spec["code"], d_code)] = dept

    users_spec = [
        {
            "email": "tariq.almaktoum@alnoor.ae",
            "full_name": "Tariq Al Maktoum",
            "job_title": "Group Chief Executive Officer",
            "employee_code": "EMP-0001",
            "phone": "+971 50 400 1001",
            "password": "Group123!",
            "is_superadmin": True,
            "memberships": [
                ("ANPM", "group_executive", "EXEC", True, True, []),
                ("ANFL", "group_executive", "LEAS", True, False, []),
                ("ANAT", "group_executive", "WKSHP", True, False, []),
            ],
        },
        {
            "email": "nadia.hassan@alnoor.ae",
            "full_name": "Nadia Hassan",
            "job_title": "Group Financial Controller",
            "employee_code": "EMP-0014",
            "phone": "+971 50 400 1014",
            "password": "Finance123!",
            "is_superadmin": False,
            "memberships": [
                ("ANPM", "finance_controller", "FIN", True, True, []),
                ("ANFL", "finance_controller", "LEAS", True, False, []),
            ],
        },
        {
            "email": "khalid.alnuaimi@alnoor.ae",
            "full_name": "Khalid Al Nuaimi",
            "job_title": "Dubai Flagship Branch Manager",
            "employee_code": "EMP-0027",
            "phone": "+971 50 400 1027",
            "password": "Dubai123!",
            "is_superadmin": False,
            "memberships": [
                ("ANPM", "branch_manager", "RENT", False, True, ["DXB-HQ"]),
            ],
        },
        {
            "email": "reem.almansoori@alnoor.ae",
            "full_name": "Reem Al Mansoori",
            "job_title": "Northern Emirates Workshop Supervisor",
            "employee_code": "EMP-0042",
            "phone": "+971 50 400 1042",
            "password": "Sharjah123!",
            "is_superadmin": False,
            "memberships": [
                ("ANAT", "operations_supervisor", "WKSHP", False, True, ["SHJ-IND", "AJM-01"]),
            ],
        },
        {
            "email": "omar.alketbi@alnoor.ae",
            "full_name": "Omar Al Ketbi",
            "job_title": "Internal Audit & Compliance Officer",
            "employee_code": "EMP-0055",
            "phone": "+971 50 400 1055",
            "password": "Audit123!",
            "is_superadmin": False,
            "memberships": [
                ("ANPM", "auditor_readonly", "FIN", True, True, []),
                ("ANFL", "auditor_readonly", "LEAS", True, False, []),
            ],
        },
    ]

    for u_spec in users_spec:
        user = await db.scalar(select(User).where(User.email == u_spec["email"]))
        if user is None:
            user = User(
                email=u_spec["email"],
                full_name=u_spec["full_name"],
                job_title=u_spec["job_title"],
                employee_code=u_spec["employee_code"],
                phone=u_spec["phone"],
                hashed_password=hash_password(u_spec["password"]),
                is_superadmin=u_spec["is_superadmin"],
                is_active=True,
            )
            db.add(user)
            await db.flush()

        for c_code, r_code, d_code, all_branches, is_default, branch_codes in u_spec["memberships"]:
            company = company_map[c_code]
            role = role_map[r_code]
            dept = dept_map.get((c_code, d_code))
            ucr = await db.scalar(
                select(UserCompanyRole).where(
                    UserCompanyRole.user_id == user.id,
                    UserCompanyRole.company_id == company.id,
                )
            )
            if ucr is None:
                ucr = UserCompanyRole(
                    user_id=user.id,
                    company_id=company.id,
                    role_id=role.id,
                    department_id=dept.id if dept else None,
                    scope_all_branches=all_branches,
                    is_default=is_default,
                    is_active=True,
                )
                db.add(ucr)
                await db.flush()

            for b_code in branch_codes:
                branch = branch_map[b_code]
                uba = await db.scalar(
                    select(UserBranchAccess).where(
                        UserBranchAccess.user_id == user.id,
                        UserBranchAccess.branch_id == branch.id,
                    )
                )
                if uba is None:
                    db.add(
                        UserBranchAccess(
                            user_id=user.id,
                            company_id=company.id,
                            branch_id=branch.id,
                        )
                    )

    await seed_enterprise_operations(db, company_map, branch_map, dept_map)
    await seed_portal_records(db)
    await db.commit()


async def main() -> None:
    async with AsyncSessionLocal() as session:
        await seed_database(session)
    print("MOBILITYOS UAE seed completed successfully.")


if __name__ == "__main__":
    asyncio.run(main())
