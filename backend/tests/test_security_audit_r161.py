from datetime import date, timedelta
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.security import generate_totp_code
from app.core.security import create_access_token
from app.models.audit import AuditLog
from app.models.automation import ApprovalRequest, AutomationExecution, DocumentRecord
from app.models.identity import User
from app.models.operations import CrmCustomer, CrmOpportunity, FleetVehicle, ProcurementSupplier
from tests.conftest import login_and_get_headers


@pytest.mark.asyncio
async def test_r161_all_roles_companies_and_branches_matrix(client: AsyncClient):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    nadia = await login_and_get_headers(client, "nadia.hassan@alnoor.ae", "Finance123!")
    khalid = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")
    reem = await login_and_get_headers(client, "reem.almansoori@alnoor.ae", "Sharjah123!")
    omar = await login_and_get_headers(client, "omar.alketbi@alnoor.ae", "Audit123!")

    # Company scopes across ANPM, ANFL, ANAT
    tariq_cos = {c["code"]: c["id"] for c in (await client.get("/api/v1/companies", headers=tariq)).json()}
    assert set(tariq_cos) == {"ANPM", "ANFL", "ANAT"}
    assert {c["code"] for c in (await client.get("/api/v1/companies", headers=nadia)).json()} == {"ANPM", "ANFL"}
    assert {c["code"] for c in (await client.get("/api/v1/companies", headers=khalid)).json()} == {"ANPM"}
    assert {c["code"] for c in (await client.get("/api/v1/companies", headers=reem)).json()} == {"ANAT"}
    assert {c["code"] for c in (await client.get("/api/v1/companies", headers=omar)).json()} == {"ANPM", "ANFL"}

    # All 7 branches verified via Group Executive, plus Branch Manager (DXB-HQ) and Ops Supervisor (SHJ-IND, AJM-01)
    expected_branches = {
        "ANPM": {"DXB-HQ", "AUH-01"},
        "ANFL": {"DXB-AQZ", "AUH-MSF", "AAN-01"},
        "ANAT": {"SHJ-IND", "AJM-01"},
    }
    branch_ids: dict[str, str] = {}
    for c_code, b_codes in expected_branches.items():
        brs = (
            await client.get("/api/v1/branches", headers={**tariq, "X-Company-Id": tariq_cos[c_code]})
        ).json()
        assert b_codes.issubset({b["code"] for b in brs})
        for b in brs:
            branch_ids[b["code"]] = b["id"]
            ok = await client.get(
                "/api/v1/dashboard/summary",
                headers={**tariq, "X-Company-Id": tariq_cos[c_code], "X-Branch-Id": b["id"]},
            )
            assert ok.status_code == 200

    assert {b["code"] for b in (await client.get("/api/v1/branches", headers=khalid)).json()} == {"DXB-HQ"}
    assert {b["code"] for b in (await client.get("/api/v1/branches", headers=reem)).json()} == {"SHJ-IND", "AJM-01"}

    # Cross-company header denial
    assert (
        await client.get("/api/v1/dashboard/summary", headers={**nadia, "X-Company-Id": tariq_cos["ANAT"]})
    ).status_code == 403
    assert (
        await client.get("/api/v1/dashboard/summary", headers={**reem, "X-Company-Id": tariq_cos["ANPM"]})
    ).status_code == 403

    # Cross-branch header denial
    assert (
        await client.get("/api/v1/dashboard/summary", headers={**khalid, "X-Branch-Id": branch_ids["AUH-01"]})
    ).status_code == 403
    assert (
        await client.get("/api/v1/dashboard/summary", headers={**reem, "X-Branch-Id": branch_ids["DXB-HQ"]})
    ).status_code == 403


@pytest.mark.asyncio
async def test_r161_unknown_tenant_branch_headers_never_500_and_audit_correctly(
    client: AsyncClient,
    db_session: AsyncSession,
):
    khalid = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")
    unknown_company = "00000000-0000-0000-0000-000000000091"
    unknown_branch = "00000000-0000-0000-0000-000000000092"

    r_co = await client.get("/api/v1/dashboard/summary", headers={**khalid, "X-Company-Id": unknown_company})
    assert r_co.status_code == 403
    assert r_co.json()["error"]["code"] == "TENANT_ACCESS_DENIED"

    r_br = await client.get("/api/v1/dashboard/summary", headers={**khalid, "X-Branch-Id": unknown_branch})
    assert r_br.status_code == 403
    assert r_br.json()["error"]["code"] == "BRANCH_ACCESS_DENIED"

    # Expired JWT token rejected with 401
    khalid_user = await db_session.scalar(select(User).where(User.email == "khalid.alnuaimi@alnoor.ae"))
    expired_tok, _ = create_access_token(
        user_id=khalid_user.id, email=khalid_user.email, expires_delta=timedelta(seconds=-30)
    )
    r_exp = await client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {expired_tok}"})
    assert r_exp.status_code == 401
    assert r_exp.json()["error"]["code"] == "INVALID_TOKEN"

    # Verify unknown-UUID attempts were logged under Khalid's own company (ANPM)
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    aud = (await client.get("/api/v1/audit-logs?status=denied&limit=100", headers=tariq)).json()["items"]
    assert any(a["action"] == "security:tenant_violation" and a["resource_id"] == unknown_company for a in aud)
    assert any(a["action"] == "security:branch_violation" and a["resource_id"] == unknown_branch for a in aud)


@pytest.mark.asyncio
async def test_r161_branch_isolation_documents_automation_orchestration_and_payroll(
    client: AsyncClient,
    db_session: AsyncSession,
):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    nadia = await login_and_get_headers(client, "nadia.hassan@alnoor.ae", "Finance123!")
    khalid = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")

    branches = (await client.get("/api/v1/branches", headers=tariq)).json()
    auh_id = next(b["id"] for b in branches if b["code"] == "AUH-01")
    dxb_id = next(b["id"] for b in branches if b["code"] == "DXB-HQ")

    # Seed/create an AUH-01 document + trigger AUH-01 approval/execution + AUH-01 payroll run
    up_auh = await client.post(
        "/api/v1/documents/upload",
        headers={**tariq, "X-Branch-Id": auh_id},
        data={"doc_type": "trade_license", "title": "AUH-01 Confidential Lease Doc", "branch_id": auh_id},
        files={"file": ("auh_doc.txt", b"AUH-01-SECRET-CHUNK-991", "text/plain")},
    )
    assert up_auh.status_code == 201
    auh_doc_id = up_auh.json()["id"]

    wfs = (await client.get("/api/v1/automation/workflows", headers=tariq)).json()
    wf_app = next(w for w in wfs if w["requires_human_approval"])
    trig_auh = await client.post(
        f"/api/v1/automation/workflows/{wf_app['id']}/trigger",
        headers={**tariq, "X-Branch-Id": auh_id},
        json={"payload": {"branch": "AUH-01"}, "branch_id": auh_id},
    )
    assert trig_auh.status_code == 200
    auh_exec_id = trig_auh.json()["execution_id"]

    auh_approval = await db_session.scalar(
        select(ApprovalRequest).where(ApprovalRequest.resource_id == auh_exec_id)
    )
    assert auh_approval is not None
    assert str(auh_approval.branch_id) == auh_id

    # Create a Finance Controller token-level AUH-01 payroll run (contains AUH employee salary/IBAN)
    prep_auh = await client.post(
        "/api/v1/hr/payroll-runs/prepare",
        headers={**nadia, "X-Branch-Id": auh_id},
        json={"period_month": "2026-10"},
    )
    assert prep_auh.status_code == 201
    auh_payroll_id = prep_auh.json()["id"]

    # Also prepare a DXB-HQ payroll run so Khalid should ONLY see DXB-HQ payroll
    prep_dxb = await client.post(
        "/api/v1/hr/payroll-runs/prepare",
        headers={**nadia, "X-Branch-Id": dxb_id},
        json={"period_month": "2026-10"},
    )
    assert prep_dxb.status_code == 201
    dxb_payroll_id = prep_dxb.json()["id"]

    # Branch Manager (DXB-HQ only) MUST NOT access or mutate AUH-01 documents/approvals/executions/orchestration
    assert (await client.post(f"/api/v1/documents/{auh_doc_id}/verify", headers=khalid)).status_code == 404
    assert (
        await client.post(
            "/api/v1/orchestration/ocr-to-erp",
            headers=khalid,
            json={"document_id": auh_doc_id, "erp_provider": "odoo"},
        )
    ).status_code == 404

    k_approvals = (await client.get("/api/v1/automation/approvals", headers=khalid)).json()
    assert str(auh_approval.id) not in {a["id"] for a in k_approvals}
    assert (
        await client.post(
            f"/api/v1/automation/approvals/{auh_approval.id}/decide",
            headers=khalid,
            json={"decision": "rejected"},
        )
    ).status_code == 404

    k_execs = (await client.get("/api/v1/automation/executions", headers=khalid)).json()
    assert auh_exec_id not in {e["id"] for e in k_execs}

    # Verify AUH-01 document & approval remained untouched in DB
    await db_session.refresh(auh_approval)
    assert auh_approval.status == "pending"
    auh_doc_row = await db_session.scalar(select(DocumentRecord).where(DocumentRecord.id == UUID(auh_doc_id)))
    assert auh_doc_row.status != "verified"
    auh_exec_row = await db_session.scalar(select(AutomationExecution).where(AutomationExecution.id == UUID(auh_exec_id)))
    assert auh_exec_row.status == "awaiting_approval"

    # Payroll confidentiality: Khalid sees DXB-HQ run, NEVER AUH-01 run or company-wide NULL runs
    k_runs = (await client.get("/api/v1/hr/payroll-runs", headers=khalid)).json()
    k_run_ids = {r["id"] for r in k_runs}
    assert dxb_payroll_id in k_run_ids
    assert auh_payroll_id not in k_run_ids
    assert all("UAE-EMP-103" not in r["wps_sif_preview"] for r in k_runs)

    # AI Isolation: Khalid's Document Intelligence agent & RAG must NOT count or cite AUH-01 doc/chunks
    k_docs = (await client.get("/api/v1/documents", headers=khalid)).json()
    assert auh_doc_id not in {d["id"] for d in k_docs}
    ai_doc = await client.post(
        "/api/v1/ai/agents/invoke",
        headers=khalid,
        json={"agent_id": "document_intelligence", "prompt": "AUH-01-SECRET-CHUNK-991 document count"},
    )
    assert ai_doc.status_code == 200
    assert f"{len(k_docs)} documents indexed" in ai_doc.json()["response_text"]
    assert all("AUH-01-SECRET-CHUNK-991" not in c["snippet"] for c in ai_doc.json()["citations"])


@pytest.mark.asyncio
async def test_r161_foreign_key_injection_dashboard_users_security_and_audit_completeness(
    client: AsyncClient,
    db_session: AsyncSession,
):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    nadia = await login_and_get_headers(client, "nadia.hassan@alnoor.ae", "Finance123!")
    khalid = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")
    reem = await login_and_get_headers(client, "reem.almansoori@alnoor.ae", "Sharjah123!")

    cos = {c["code"]: c["id"] for c in (await client.get("/api/v1/companies", headers=tariq)).json()}
    anat_id = UUID(cos["ANAT"])
    anpm_id = UUID(cos["ANPM"])

    anat_cust = await db_session.scalar(select(CrmCustomer).where(CrmCustomer.company_id == anat_id).limit(1))
    anat_opp = await db_session.scalar(select(CrmOpportunity).where(CrmOpportunity.company_id == anat_id).limit(1))
    anat_sup = await db_session.scalar(select(ProcurementSupplier).where(ProcurementSupplier.company_id == anat_id).limit(1))
    dxb_cust = await db_session.scalar(select(CrmCustomer).where(CrmCustomer.company_id == anpm_id).limit(1))
    dxb_veh = await db_session.scalar(select(FleetVehicle).where(FleetVehicle.company_id == anpm_id).limit(1))
    auh_branch_id = next(
        b["id"] for b in (await client.get("/api/v1/branches", headers=tariq)).json() if b["code"] == "AUH-01"
    )

    # FK injection blocked (404) across Finance Invoice, CRM Interaction, and Procurement Part
    inv_fk = await client.post(
        "/api/v1/finance/invoices",
        headers=nadia,
        json={"invoice_type": "customer_invoice", "customer_id": str(anat_cust.id), "due_date": date.today().isoformat(), "subtotal_aed": 500.0},
    )
    assert inv_fk.status_code == 404

    inter_fk = await client.post(
        "/api/v1/crm/interactions",
        headers=khalid,
        json={"customer_id": str(dxb_cust.id), "opportunity_id": str(anat_opp.id), "channel": "call", "summary": "Cross-tenant FK probe"},
    )
    assert inter_fk.status_code == 404

    part_fk = await client.post(
        "/api/v1/procurement/parts",
        headers=khalid,
        json={"sku": "SEC-PROBE-01", "name": "Probe Part", "unit_cost_aed": 100.0, "stock_qty": 1, "supplier_id": str(anat_sup.id)},
    )
    assert part_fk.status_code == 404

    # Dashboard, Users, and Security Posture isolation
    k_dash = (await client.get("/api/v1/dashboard/summary", headers=khalid)).json()
    assert k_dash["total_companies_in_group"] == 1
    assert k_dash["accessible_branches"] == 1

    n_dash = (await client.get("/api/v1/dashboard/summary", headers=nadia)).json()
    assert n_dash["total_companies_in_group"] == 2

    k_users = (await client.get("/api/v1/users", headers=khalid)).json()
    assert {u["email"] for u in k_users} == {"khalid.alnuaimi@alnoor.ae"}

    # Enroll MFA for Reem (ANAT only) -> ANPM security/posture MUST NOT leak Reem's MFA enrollment
    enroll = (await client.post("/api/v1/security/mfa/enroll", headers=reem)).json()
    ver = await client.post("/api/v1/security/mfa/verify", headers=reem, json={"code": generate_totp_code(enroll["secret"])})
    assert ver.status_code == 200 and ver.json()["mfa_enabled"] is True

    k_posture = (await client.get("/api/v1/security/posture", headers=khalid)).json()
    assert k_posture["mfa_enrolled_users_group"] == 0

    # Audit completeness: secondary permission denials & body/transfer branch denials logged
    r_orch = await client.post(
        "/api/v1/orchestration/crm-to-odoo",
        headers=khalid,
        json={
            "opportunity_id": str(anat_opp.id),
            "vehicle_id": str(dxb_veh.id),
            "driver_name": "Audit Probe",
            "driver_license_no": "DXB-001",
            "start_date": date.today().isoformat(),
            "end_date": (date.today() + timedelta(days=1)).isoformat(),
        },
    )
    assert r_orch.status_code == 403

    r_suite = await client.post("/api/v1/ai/intelligence-suites/compliance_intel", headers=reem)
    assert r_suite.status_code == 403

    r_veh_body = await client.post(
        "/api/v1/fleet/vehicles",
        headers=khalid,
        json={
            "branch_id": auh_branch_id,
            "vin": "PROBEVINR16100001",
            "plate_number": "DXB-R161",
            "make": "Toyota",
            "model": "Camry",
            "year": 2025,
            "daily_rate_aed": 250.0,
            "monthly_rate_aed": 5000.0,
            "insurance_expiry": (date.today() + timedelta(days=90)).isoformat(),
            "mulkiya_expiry": (date.today() + timedelta(days=90)).isoformat(),
        },
    )
    assert r_veh_body.status_code == 403

    r_xfer = await client.post(
        f"/api/v1/fleet/vehicles/{dxb_veh.id}/transfer",
        headers=khalid,
        json={"target_branch_id": auh_branch_id, "notes": "Cross branch probe"},
    )
    assert r_xfer.status_code == 403

    denied_rows = (
        await db_session.scalars(select(AuditLog).where(AuditLog.status == "denied"))
    ).all()
    assert any(
        d.actor_email == "khalid.alnuaimi@alnoor.ae"
        and d.action == "security:permission_denied"
        and d.resource_id == "finance:write"
        for d in denied_rows
    )
    assert any(
        d.actor_email == "reem.almansoori@alnoor.ae"
        and d.action == "security:permission_denied"
        and d.resource_id == "audit:read"
        for d in denied_rows
    )
    assert sum(
        1
        for d in denied_rows
        if d.actor_email == "khalid.alnuaimi@alnoor.ae"
        and d.action == "security:branch_violation"
        and d.resource_id == auh_branch_id
    ) >= 3
