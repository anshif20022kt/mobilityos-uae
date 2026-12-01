from datetime import date, timedelta

import pytest
from httpx import AsyncClient

from app.api.v1.security import generate_totp_code
from app.core.rate_limit import rate_limiter
from tests.conftest import login_and_get_headers


@pytest.mark.asyncio
async def test_release_16_cross_module_orchestration_and_idempotency(client: AsyncClient):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")

    # Flow 1: CRM -> Contract -> Fleet -> Invoice -> Payment -> Odoo Sandbox Queue (with Idempotency-Key)
    opps = (await client.get("/api/v1/crm/opportunities", headers=tariq)).json()
    vehicles = (await client.get("/api/v1/fleet/vehicles", headers=tariq)).json()
    avail_v = next(v for v in vehicles if v["status"] == "available")

    payload = {
        "opportunity_id": opps[0]["id"],
        "vehicle_id": avail_v["id"],
        "driver_name": "Hamdan Al Maktoum",
        "driver_license_no": "DXB-DL-16001",
        "start_date": date.today().isoformat(),
        "end_date": (date.today() + timedelta(days=5)).isoformat(),
        "deposit_aed": 2500.0,
        "erp_provider": "odoo",
    }
    idem_headers = {**tariq, "Idempotency-Key": "r16-crm-odoo-001"}
    r1 = await client.post("/api/v1/orchestration/crm-to-odoo", headers=idem_headers, json=payload)
    assert r1.status_code == 200, r1.text
    assert r1.json()["erp_sync_status"] == "sandbox_simulated"
    assert len(r1.json()["steps_trace"]) == 4

    # Duplicate Idempotency-Key returns replay without creating duplicate contract
    r_replay = await client.post("/api/v1/orchestration/crm-to-odoo", headers=idem_headers, json=payload)
    assert r_replay.status_code == 200
    assert r_replay.json()["idempotent_replay"] is True
    assert r_replay.json()["correlation_id"] == r1.json()["correlation_id"]

    # Same Idempotency-Key with different payload -> 409 Conflict
    r_conflict = await client.post(
        "/api/v1/orchestration/crm-to-odoo",
        headers=idem_headers,
        json={**payload, "deposit_aed": 9999.0},
    )
    assert r_conflict.status_code == 409

    # Flow 2: Fleet -> Workshop -> PO -> GRN -> Vendor Bill -> SAP Queue
    sups = (await client.get("/api/v1/procurement/suppliers", headers=tariq)).json()
    f2 = await client.post(
        "/api/v1/orchestration/fleet-to-vendor-bill",
        headers={**tariq, "Idempotency-Key": "r16-fleet-bill-001"},
        json={
            "vehicle_id": avail_v["id"],
            "supplier_id": sups[0]["id"],
            "technician_name": "Samer Haddad",
            "issue_description": "Brake rotors and caliper overhaul",
            "labor_cost_aed": 900.0,
            "parts_cost_aed": 2200.0,
            "erp_provider": "sap",
        },
    )
    assert f2.status_code == 200, f2.text
    assert f2.json()["erp_sync_status"] == "sandbox_simulated"

    # Flow 3: HR -> Compliance -> WPS SIF
    f3 = await client.post("/api/v1/orchestration/hr-to-wps?period_month=2026-12", headers=tariq)
    assert f3.status_code == 200
    assert len(f3.json()["steps_trace"]) == 2

    # Flow 4: OCR -> Approval Gate / ERP Queue
    docs = (await client.get("/api/v1/documents", headers=tariq)).json()
    verified_doc = next(d for d in docs if d["status"] == "verified")
    f4 = await client.post(
        "/api/v1/orchestration/ocr-to-erp",
        headers=tariq,
        json={"document_id": verified_doc["id"], "erp_provider": "odoo"},
    )
    assert f4.status_code == 200 and f4.json()["status"] == "completed"

    # Consistency check & sagas list
    cons = await client.get("/api/v1/orchestration/consistency-checks", headers=tariq)
    assert cons.status_code == 200
    sagas = await client.get("/api/v1/orchestration/sagas", headers=tariq)
    assert sagas.status_code == 200 and len(sagas.json()) >= 3


@pytest.mark.asyncio
async def test_release_16_security_mfa_sessions_rate_limit_admin_erp_and_ai(client: AsyncClient):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")

    # MFA Enroll + RFC 6238 Verify
    enroll = await client.post("/api/v1/security/mfa/enroll", headers=tariq)
    assert enroll.status_code == 200
    secret = enroll.json()["secret"]
    code = generate_totp_code(secret)
    ver = await client.post("/api/v1/security/mfa/verify", headers=tariq, json={"code": code})
    assert ver.status_code == 200 and ver.json()["mfa_enabled"] is True

    # Sessions list + Security posture
    sessions = await client.get("/api/v1/security/sessions", headers=tariq)
    assert sessions.status_code == 200 and len(sessions.json()) >= 1
    posture = await client.get("/api/v1/security/posture", headers=tariq)
    assert posture.status_code == 200 and posture.json()["rate_limiting_active"] is True

    # Rate limit enforcement (test override header)
    rate_limiter.reset()
    rl_headers = {**tariq, "X-RateLimit-Scope": "pytest-rl", "X-Test-RateLimit": "2"}
    assert (await client.get("/api/v1/security/mfa/status", headers=rl_headers)).status_code == 200
    assert (await client.get("/api/v1/security/mfa/status", headers=rl_headers)).status_code == 200
    assert (await client.get("/api/v1/security/mfa/status", headers=rl_headers)).status_code == 429

    # Enterprise Admin tenant config, feature flags & approval policies
    cfg = await client.get("/api/v1/admin/tenant-config", headers=tariq)
    assert cfg.status_code == 200 and cfg.json()["release_version"] == "1.6.0"
    upd = await client.patch(
        "/api/v1/admin/tenant-config",
        headers=tariq,
        json={"feature_flags": {"enable_ai_agents": True}, "rate_limit_rpm": 300},
    )
    assert upd.status_code == 200 and upd.json()["rate_limit_rpm"] == 300
    pols = await client.get("/api/v1/admin/approval-policies", headers=tariq)
    assert pols.status_code == 200 and len(pols.json()) >= 3

    # ERP Sync Queue retry -> dead_letter & mapping preview
    invs = (await client.get("/api/v1/finance/invoices", headers=tariq)).json()
    m_prev = await client.get(f"/api/v1/integrations/erp/mappings/sap/invoice/{invs[0]['id']}", headers=tariq)
    assert m_prev.status_code == 200 and m_prev.json()["mapped_payload"]["TransactionCurrency"] == "AED"

    q_items = (await client.get("/api/v1/integrations/sync-queue", headers=tariq)).json()
    assert len(q_items) >= 1
    qid = q_items[0]["id"]
    for _ in range(3):
        r_try = await client.post(f"/api/v1/integrations/sync-queue/{qid}/retry", headers=tariq)
    assert r_try.status_code == 200 and r_try.json()["status"] == "dead_letter"

    # 4 Release 1.6 AI Intelligence Suites + RBAC guard
    suites = await client.get("/api/v1/ai/intelligence-suites", headers=tariq)
    assert suites.status_code == 200 and len(suites.json()) == 4
    exec_suite = await client.post("/api/v1/ai/intelligence-suites/executive_decision_intel", headers=tariq)
    assert exec_suite.status_code == 200 and len(exec_suite.json()["recommendations"]) >= 2

    reem = await login_and_get_headers(client, "reem.almansoori@alnoor.ae", "Sharjah123!")
    reem_comp = await client.post("/api/v1/ai/intelligence-suites/compliance_intel", headers=reem)
    assert reem_comp.status_code == 403
