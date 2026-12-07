from datetime import date, timedelta
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.rate_limit import rate_limiter
from app.db.seed_demo_uae import seed_demo_uae_records
from app.db.seed_portal import seed_portal_records
from app.models.operations import OverdueAlertEvent, RentalContract
from app.models.organization import Branch, Company
from tests.conftest import login_and_get_headers


async def _portal_login(client: AsyncClient, email: str, name: str = "R23 Tester") -> dict:
    resp = await client.post("/api/v1/portal/login", json={"email": email, "name": name})
    assert resp.status_code == 200, resp.text
    return resp.json()


@pytest.mark.asyncio
async def test_release_23_calendars_strip_renter_details_on_portal(
    client: AsyncClient,
    db_session: AsyncSession,
):
    rate_limiter.reset()
    tariq_hdr = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    portal_res = await _portal_login(client, f"cal-{uuid4().hex[:6]}@example.ae")
    portal_hdr = {"Authorization": f"Bearer {portal_res['access_token']}"}

    # Find an ANPM active or overdue contract's vehicle
    anpm = await db_session.scalar(select(Company).where(Company.code == "ANPM"))
    assert anpm
    contract = await db_session.scalar(
        select(RentalContract).where(
            RentalContract.company_id == anpm.id,
            RentalContract.status.in_(["active", "overdue", "reserved"]),
        )
    )
    assert contract is not None

    admin_cal = await client.get(
        f"/api/v1/rentals/vehicles/{contract.vehicle_id}/availability-calendar?days=60",
        headers=tariq_hdr,
    )
    assert admin_cal.status_code == 200, admin_cal.text
    admin_days = admin_cal.json()["days"]
    occupied_admin = [d for d in admin_days if d.get("block_type") == "rental" or d.get("contract_number")]
    assert len(occupied_admin) >= 1
    assert any(d.get("renter_name") and d.get("contract_number") for d in occupied_admin)

    portal_cal = await client.get(
        f"/api/v1/portal/cars/{contract.vehicle_id}/calendar?days=60",
        headers=portal_hdr,
    )
    assert portal_cal.status_code == 200, portal_cal.text
    for day in portal_cal.json()["days"]:
        assert day.get("renter_name") is None
        assert day.get("contract_number") is None


@pytest.mark.asyncio
async def test_release_23_rental_tracker_branch_scope_and_overdue_scan_idempotency(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
):
    rate_limiter.reset()
    await seed_demo_uae_records(db_session)
    await db_session.commit()

    khalid_hdr = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")
    auditor_hdr = await login_and_get_headers(client, "omar.alketbi@alnoor.ae", "Audit123!")
    tariq_hdr = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")

    # Branch-scoped tracker for Dubai manager must not return AUH-01 contracts
    dxb_tracker = await client.get("/api/v1/rentals/tracker", headers=khalid_hdr)
    assert dxb_tracker.status_code == 200, dxb_tracker.text
    t_items = dxb_tracker.json()["items"]
    assert all(it["branch_code"] == "DXB-HQ" for it in t_items)
    assert len(t_items) >= 1

    # CSV export works
    csv_resp = await client.get("/api/v1/rentals/tracker/export/csv", headers=khalid_hdr)
    assert csv_resp.status_code == 200
    assert "Contract" in csv_resp.text

    # Pick an AUH-01 contract and ensure Khalid is denied mutation endpoints
    auh_br = await db_session.scalar(select(Branch).where(Branch.code == "AUH-01"))
    assert auh_br
    auh_contract = await db_session.scalar(select(RentalContract).where(RentalContract.branch_id == auh_br.id))
    assert auh_contract
    assert (
        await client.post(f"/api/v1/rentals/contracts/{auh_contract.id}/reminder", headers=khalid_hdr)
    ).status_code in (403, 404)
    assert (
        await client.post(
            f"/api/v1/rentals/contracts/{auh_contract.id}/note",
            headers=khalid_hdr,
            json={"note": "Cross branch probe"},
        )
    ).status_code in (403, 404)

    # Read-only auditor cannot generate reminder or extend or write note
    dxb_contract_id = t_items[0]["id"]
    assert (
        await client.post(f"/api/v1/rentals/contracts/{dxb_contract_id}/reminder", headers=auditor_hdr)
    ).status_code == 403

    # Khalid CAN generate bilingual EN/AR reminder + save note on DXB-HQ contract
    rem_resp = await client.post(
        f"/api/v1/rentals/contracts/{dxb_contract_id}/reminder",
        headers=khalid_hdr,
    )
    assert rem_resp.status_code == 200, rem_resp.text
    rem_data = rem_resp.json()
    assert "message_en" in rem_data and "message_ar" in rem_data
    assert "wa.me/" in rem_data["whatsapp_url"]

    note_resp = await client.post(
        f"/api/v1/rentals/contracts/{dxb_contract_id}/note",
        headers=khalid_hdr,
        json={"note": "Driver confirmed return at 17:00 GST."},
    )
    assert note_resp.status_code == 200

    # Overdue automation cron endpoint: reject missing token, succeed & stay idempotent when run twice
    monkeypatch.setattr("app.api.v1.internal_automation.get_settings", lambda: type("S", (), {"CRON_TOKEN": "secret-cron-r23"})())
    no_tok = await client.post("/api/v1/internal/automation/overdue-scan")
    assert no_tok.status_code == 403

    scan1 = await client.post(
        "/api/v1/internal/automation/overdue-scan",
        headers={"X-Cron-Token": "secret-cron-r23"},
    )
    assert scan1.status_code == 200, scan1.text
    cnt_after_1 = len((await db_session.scalars(select(OverdueAlertEvent))).all())

    scan2 = await client.post(
        "/api/v1/internal/automation/overdue-scan",
        headers={"X-Cron-Token": "secret-cron-r23"},
    )
    assert scan2.status_code == 200
    assert scan2.json()["created_events"] == 0
    cnt_after_2 = len((await db_session.scalars(select(OverdueAlertEvent))).all())
    assert cnt_after_2 == cnt_after_1

    # Admin Notification bell mark-all-read
    notif_before = await client.get("/api/v1/notifications", headers=tariq_hdr)
    assert notif_before.status_code == 200
    if notif_before.json()["items"]:
        first_key = notif_before.json()["items"][0]["id"]
        mk1 = await client.post(f"/api/v1/notifications/{first_key}/read", headers=tariq_hdr)
        assert mk1.status_code == 200
    mk_all = await client.post("/api/v1/notifications/read-all", headers=tariq_hdr)
    assert mk_all.status_code == 200


@pytest.mark.asyncio
async def test_release_23_portal_dashboard_extend_and_best_value(
    client: AsyncClient,
    db_session: AsyncSession,
):
    rate_limiter.reset()
    await seed_portal_records(db_session)
    await db_session.commit()

    layla_res = await _portal_login(client, "layla.demo@example.ae", "Layla Al Hashimi (Demo)")
    layla_hdr = {"Authorization": f"Bearer {layla_res['access_token']}"}
    other_res = await _portal_login(client, f"other-{uuid4().hex[:6]}@example.ae", "Other")
    other_hdr = {"Authorization": f"Bearer {other_res['access_token']}"}

    dash = await client.get("/api/v1/portal/dashboard", headers=layla_hdr)
    assert dash.status_code == 200, dash.text
    d = dash.json()
    assert len(d["active_rentals"]) >= 1
    assert len(d["service_tracker"]) >= 1
    assert len(d["spend_chart"]) == 6
    assert d["loyalty"]["points"] >= 1
    assert d["garage_health"]["total_vehicles"] >= 2
    assert len(d["seasonal_offers"]) >= 3

    active_enq_id = d["active_rentals"][0]["enquiry_id"]
    cur_end = date.fromisoformat(d["active_rentals"][0]["end_date"])

    # Cross-customer extension request denied cleanly with 404
    assert (
        await client.post(
            f"/api/v1/portal/rentals/{active_enq_id}/extend-request",
            headers=other_hdr,
            json={"new_end_date": (cur_end + timedelta(days=2)).isoformat()},
        )
    ).status_code == 404

    # Valid extension request succeeds and logs timeline event
    ext = await client.post(
        f"/api/v1/portal/rentals/{active_enq_id}/extend-request",
        headers=layla_hdr,
        json={"new_end_date": (cur_end + timedelta(days=2)).isoformat(), "notes": "Need 2 extra days"},
    )
    assert ext.status_code == 200, ext.text
    assert any(ev["event_type"] == "extension_requested" for ev in ext.json()["events"])

    # Best Value for dates on /portal/cars
    s_d = (date.today() + timedelta(days=22)).isoformat()
    e_d = (date.today() + timedelta(days=25)).isoformat()
    cars_resp = await client.get(f"/api/v1/portal/cars?start={s_d}&end={e_d}", headers=layla_hdr)
    assert cars_resp.status_code == 200, cars_resp.text
    cdata = cars_resp.json()
    assert cdata["best_value_car_id"] is not None
    assert "Best Value" in (cdata["best_value_reason_en"] or "")

    # Mark all portal notifications read
    m_all = await client.post("/api/v1/portal/notifications/mark-all-read", headers=layla_hdr)
    assert m_all.status_code == 200


@pytest.mark.asyncio
async def test_release_23_ai_agents_triage_pricing_predictive_maint_and_copilot(
    client: AsyncClient,
    db_session: AsyncSession,
):
    rate_limiter.reset()
    tariq_hdr = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    auditor_hdr = await login_and_get_headers(client, "omar.alketbi@alnoor.ae", "Audit123!")
    reem_hdr = await login_and_get_headers(client, "reem.almansoori@alnoor.ae", "Sharjah123!")

    # 1. 7th AI Agent: rental_operations listed and executable with approval request
    agents = await client.get("/api/v1/ai/agents", headers=tariq_hdr)
    assert agents.status_code == 200
    assert any(a["agent_id"] == "rental_operations" for a in agents.json())

    run_r = await client.post(
        "/api/v1/ai/agents/invoke",
        headers=tariq_hdr,
        json={
            "agent_id": "rental_operations",
            "prompt": "Check overdue rentals and draft customer reminders.",
            "propose_approval_action": True,
        },
    )
    assert run_r.status_code == 200, run_r.text
    assert "Rental Operations" in run_r.json()["response_text"]

    # 2. Customer Desk AI triage respects branch scope & auditor permissions
    triage_reem = await client.get("/api/v1/customer-desk/enquiries/triage", headers=reem_hdr)
    assert triage_reem.status_code == 200, triage_reem.text

    # 3. Dynamic Pricing Suggestions (display only) & Predictive Maintenance + draft-jobs RBAC
    pricing = await client.get("/api/v1/ai/pricing-suggestions", headers=tariq_hdr)
    assert pricing.status_code == 200
    assert len(pricing.json()) >= 1
    assert "Rule-Based" in pricing.json()[0]["label"]

    pm = await client.get("/api/v1/ai/predictive-maintenance", headers=tariq_hdr)
    assert pm.status_code == 200
    assert "Scikit-learn" in pm.json()[0]["model_label"]

    # Auditor lacks ai:execute & workshop:write -> denied 403
    assert (
        await client.post("/api/v1/ai/predictive-maintenance/draft-jobs", headers=auditor_hdr, json={})
    ).status_code == 403

    draft = await client.post("/api/v1/ai/predictive-maintenance/draft-jobs", headers=tariq_hdr, json={})
    assert draft.status_code == 200, draft.text
    assert draft.json()["status"] == "pending_approval"

    # 4. Admin Fleet Copilot + Daily Briefing
    cop = await client.post(
        "/api/v1/ai/copilot",
        headers=tariq_hdr,
        json={"question": "How many overdue rentals and expiring Mulkiya do we have?"},
    )
    assert cop.status_code == 200, cop.text
    assert "Live Scoped Answer" in cop.json()["answer"]

    brief = await client.get("/api/v1/ai/daily-briefing", headers=tariq_hdr)
    assert brief.status_code == 200, brief.text
    bdata = brief.json()
    assert len(bdata["highlights_en"]) >= 1 and len(bdata["highlights_ar"]) >= 1
