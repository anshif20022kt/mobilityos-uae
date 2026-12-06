from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.rate_limit import rate_limiter
from app.core.security import PORTAL_TOKEN_AUDIENCE, decode_token
from app.db.seed_portal import seed_portal_records
from app.models.operations import FleetVehicle, RentalContract, WorkshopJobCard
from app.models.organization import Branch, Company
from app.models.portal import (
    PortalChatMessage,
    PortalCustomer,
    PortalEnquiry,
    PortalEnquiryEvent,
    PortalGarageVehicle,
)
from tests.conftest import login_and_get_headers


async def _portal_login(client: AsyncClient, email: str, name: str = "Portal Tester") -> dict:
    resp = await client.post("/api/v1/portal/login", json={"email": email, "name": name})
    assert resp.status_code == 200, resp.text
    return resp.json()


@pytest.mark.asyncio
async def test_release_22_public_catalogues_and_seed_idempotency(
    client: AsyncClient,
    db_session: AsyncSession,
):
    rate_limiter.reset()

    cars_resp = await client.get("/api/v1/public/cars")
    assert cars_resp.status_code == 200, cars_resp.text
    assert "max-age=60" in cars_resp.headers.get("cache-control", "")
    cars_data = cars_resp.json()
    assert cars_data["total"] >= 1
    first_car = cars_data["items"][0]
    for sensitive in ("vin", "odometer", "odometer_km", "purchase_price", "insurance_policy"):
        assert sensitive not in first_car

    svc_resp = await client.get("/api/v1/public/services")
    assert svc_resp.status_code == 200, svc_resp.text
    assert "max-age=60" in svc_resp.headers.get("cache-control", "")
    svc_data = svc_resp.json()
    assert svc_data["total"] >= 10

    # Double run seed_portal_records must be strictly idempotent
    counts1 = await seed_portal_records(db_session)
    await db_session.commit()
    counts2 = await seed_portal_records(db_session)
    await db_session.commit()
    assert counts1["services_added"] == 0 and counts2["services_added"] == 0
    assert counts1["enquiries_added"] == 0 and counts2["enquiries_added"] == 0


@pytest.mark.asyncio
async def test_release_22_cross_token_isolation(client: AsyncClient):
    rate_limiter.reset()
    portal_res = await _portal_login(client, f"CROSS.TEST.{uuid4().hex[:6]}@TEST.INVALID", "Cross Token")
    assert portal_res["customer"]["email"].endswith("@test.invalid")
    assert portal_res["customer"]["email"] == portal_res["customer"]["email"].lower()

    payload = decode_token(portal_res["access_token"], audience=PORTAL_TOKEN_AUDIENCE)
    assert payload["aud"] == "mobilityos-portal"
    assert payload["type"] == "portal_access"

    portal_hdr = {"Authorization": f"Bearer {portal_res['access_token']}"}
    admin_hdr = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")

    # Portal token must be rejected with 401 across 22 internal endpoints
    internal_paths = [
        ("GET", "/api/v1/auth/me"),
        ("GET", "/api/v1/branches"),
        ("GET", "/api/v1/companies"),
        ("GET", "/api/v1/dashboard/summary"),
        ("GET", "/api/v1/notifications"),
        ("GET", "/api/v1/search?q=Patrol"),
        ("GET", "/api/v1/fleet/vehicles"),
        ("GET", "/api/v1/rentals/contracts"),
        ("GET", "/api/v1/rentals/available-vehicles"),
        ("GET", "/api/v1/workshop/jobs"),
        ("GET", "/api/v1/crm/customers"),
        ("GET", "/api/v1/finance/invoices"),
        ("GET", "/api/v1/hr/employees"),
        ("GET", "/api/v1/hr/payroll-runs"),
        ("GET", "/api/v1/procurement/purchase-orders"),
        ("GET", "/api/v1/documents"),
        ("GET", "/api/v1/automation/workflows"),
        ("GET", "/api/v1/audit-logs"),
        ("GET", "/api/v1/analytics/crm"),
        ("GET", "/api/v1/customer-desk/enquiries"),
        ("GET", "/api/v1/customer-desk/enquiries/export/csv"),
        ("GET", "/api/v1/admin/tenant-config"),
    ]
    assert len(internal_paths) >= 20
    for method, path in internal_paths:
        resp = await client.request(method, path, headers=portal_hdr)
        assert resp.status_code == 401, f"{method} {path} accepted portal token ({resp.status_code})"

    # Internal admin token must be rejected with 401 on all /api/v1/portal/* authenticated endpoints
    portal_paths = [
        ("GET", "/api/v1/portal/me", None),
        ("GET", "/api/v1/portal/branches", None),
        ("GET", "/api/v1/portal/cars", None),
        ("GET", "/api/v1/portal/services", None),
        ("GET", "/api/v1/portal/enquiries", None),
        ("POST", "/api/v1/portal/enquiries/general", {"notes": "test"}),
        ("GET", "/api/v1/portal/notifications", None),
        ("GET", "/api/v1/portal/garage", None),
        ("GET", "/api/v1/portal/chat", None),
        ("POST", "/api/v1/portal/chat", {"message": "hello", "session_id": "default"}),
    ]
    for method, path, body in portal_paths:
        resp = await client.request(method, path, headers=admin_hdr, json=body)
        assert resp.status_code == 401, f"{method} {path} accepted internal token ({resp.status_code})"


@pytest.mark.asyncio
async def test_release_22_customer_isolation_validation_and_quote(
    client: AsyncClient,
    db_session: AsyncSession,
):
    rate_limiter.reset()
    email_a = f"cust-a-{uuid4().hex[:6]}@example.ae"
    email_b = f"cust-b-{uuid4().hex[:6]}@example.ae"
    tok_a = (await _portal_login(client, email_a, "Customer A"))["access_token"]
    tok_b = (await _portal_login(client, email_b, "Customer B"))["access_token"]
    hdr_a = {"Authorization": f"Bearer {tok_a}"}
    hdr_b = {"Authorization": f"Bearer {tok_b}"}

    # Honeypot rejected
    bot_resp = await client.post(
        "/api/v1/portal/login",
        json={"email": "bot@example.com", "website": "https://spam.invalid"},
    )
    assert bot_resp.status_code == 400
    assert bot_resp.json()["error"]["code"] == "INVALID_SUBMISSION"

    # UAE plate validation + XSS HTML stripping on service enquiry
    bad_plate = await client.post(
        "/api/v1/portal/enquiries/service",
        headers=hdr_a,
        json={
            "service_type": "SRV-OIL-FILTER",
            "vehicle_make": "Toyota",
            "vehicle_model": "Land Cruiser",
            "vehicle_year": 2023,
            "vehicle_plate": "INVALID_PLATE",
            "preferred_date": (date.today() + timedelta(days=5)).isoformat(),
        },
    )
    assert bad_plate.status_code == 400
    assert bad_plate.json()["error"]["code"] == "INVALID_UAE_PLATE"

    good_srv = await client.post(
        "/api/v1/portal/enquiries/service",
        headers=hdr_a,
        json={
            "service_type": "SRV-OIL-FILTER",
            "vehicle_make": "Toyota",
            "vehicle_model": "Land Cruiser",
            "vehicle_year": 2023,
            "vehicle_plate": "dxb-a-48210",
            "preferred_date": (date.today() + timedelta(days=5)).isoformat(),
            "notes": '<script>alert("xss")</script><img src=x onerror=alert(1)>Please check AC filter',
        },
    )
    assert good_srv.status_code == 201, good_srv.text
    srv_data = good_srv.json()
    assert srv_data["vehicle_plate"] == "DXB-A-48210"
    assert "<script" not in (srv_data["notes"] or "").lower()
    assert "<img" not in (srv_data["notes"] or "").lower()
    assert "Please check AC filter" in (srv_data["notes"] or "")

    # Add-ons & 5% VAT quote accuracy
    s_date = (date.today() + timedelta(days=25)).isoformat()
    e_date = (date.today() + timedelta(days=28)).isoformat()
    cars_resp = await client.get(
        f"/api/v1/portal/cars?start={s_date}&end={e_date}&add_ons=gps,full_insurance",
        headers=hdr_a,
    )
    assert cars_resp.status_code == 200
    avail = [c for c in cars_resp.json()["items"] if c["availability_state"] == "available"]
    assert avail
    quote = avail[0]["quote"]
    assert quote["days"] == 3
    assert Decimal(quote["vat_rate_pct"]) == Decimal("5.00")
    assert Decimal(quote["add_ons_subtotal_aed"]) == Decimal("300.00")  # (25 + 75) * 3 days
    expected_vat = (Decimal(quote["subtotal_aed"]) * Decimal("0.05")).quantize(Decimal("0.01"))
    assert Decimal(quote["vat_amount_aed"]) == expected_vat
    assert Decimal(quote["total_aed"]) == Decimal(quote["subtotal_aed"]) + expected_vat

    # Garage CRUD + Customer B strict 404 isolation
    g_resp = await client.post(
        "/api/v1/portal/garage",
        headers=hdr_a,
        json={
            "make": "Nissan",
            "model": "Patrol",
            "year": 2024,
            "plate_number": "AUH-12-9090",
            "mulkiya_expiry": (date.today() + timedelta(days=20)).isoformat(),
            "insurance_expiry": (date.today() + timedelta(days=45)).isoformat(),
            "odometer_km": 18500,
        },
    )
    assert g_resp.status_code == 201, g_resp.text
    garage_id = g_resp.json()["id"]

    # Customer B cannot see or touch Customer A's enquiries or garage vehicle
    assert (await client.get(f"/api/v1/portal/enquiries/{srv_data['id']}", headers=hdr_b)).status_code == 404
    assert (await client.post(f"/api/v1/portal/enquiries/{srv_data['id']}/mark-read", headers=hdr_b)).status_code == 404
    assert (await client.patch(f"/api/v1/portal/garage/{garage_id}", headers=hdr_b, json={"odometer_km": 1})).status_code == 404
    assert (await client.delete(f"/api/v1/portal/garage/{garage_id}", headers=hdr_b)).status_code == 404
    assert srv_data["id"] not in {e["id"] for e in (await client.get("/api/v1/portal/enquiries", headers=hdr_b)).json()}
    assert garage_id not in {g["id"] for g in (await client.get("/api/v1/portal/garage", headers=hdr_b)).json()}

    # Cleanup
    await client.delete(f"/api/v1/portal/garage/{garage_id}", headers=hdr_a)


@pytest.mark.asyncio
async def test_release_22_customer_desk_rbac_branch_scope_approval_and_overlap(
    client: AsyncClient,
    db_session: AsyncSession,
):
    rate_limiter.reset()
    c1_tok = (await _portal_login(client, f"desk-c1-{uuid4().hex[:6]}@example.ae", "Noor Al Zaabi"))["access_token"]
    c2_tok = (await _portal_login(client, f"desk-c2-{uuid4().hex[:6]}@example.ae", "Hamdan Al Mansoori"))["access_token"]
    c1_hdr = {"Authorization": f"Bearer {c1_tok}"}
    c2_hdr = {"Authorization": f"Bearer {c2_tok}"}

    # Find one ANPM DXB-HQ vehicle and one ANAT vehicle (inside Reem's branch scope)
    anpm_dxb_branch = await db_session.scalar(select(Branch).where(Branch.code == "DXB-HQ"))
    shj_branch = await db_session.scalar(select(Branch).where(Branch.code == "SHJ-IND"))
    anat_company = await db_session.scalar(select(Company).where(Company.code == "ANAT"))
    assert anpm_dxb_branch and shj_branch and anat_company

    dxb_veh = await db_session.scalar(
        select(FleetVehicle).where(FleetVehicle.branch_id == anpm_dxb_branch.id, FleetVehicle.status == "available")
    )
    anat_veh = await db_session.scalar(
        select(FleetVehicle).where(FleetVehicle.company_id == anat_company.id, FleetVehicle.status == "available")
    )
    if anat_veh is None:
        anat_veh = await db_session.scalar(select(FleetVehicle).where(FleetVehicle.company_id == anat_company.id))
        if anat_veh:
            anat_veh.status = "available"
            await db_session.commit()
    assert dxb_veh and anat_veh

    # Near-future window (+10d .. +13d) avoids Mulkiya expiry window on seeded vehicles
    s_date = (date.today() + timedelta(days=10)).isoformat()
    e_date = (date.today() + timedelta(days=13)).isoformat()

    # Pick a DXB-HQ vehicle that is genuinely available in that window
    dxb_cars_resp = await client.get(
        f"/api/v1/portal/cars?start={s_date}&end={e_date}",
        headers=c1_hdr,
    )
    assert dxb_cars_resp.status_code == 200
    dxb_avail = [
        c
        for c in dxb_cars_resp.json()["items"]
        if c["branch_code"] == "DXB-HQ" and c["availability_state"] == "available"
    ]
    assert dxb_avail
    dxb_veh_id = dxb_avail[0]["id"]

    dxb_enq_resp = await client.post(
        "/api/v1/portal/enquiries/rental",
        headers=c1_hdr,
        json={"vehicle_id": dxb_veh_id, "start_date": s_date, "end_date": e_date, "add_ons": ["gps"]},
    )
    assert dxb_enq_resp.status_code == 201, dxb_enq_resp.text
    dxb_enq_id = dxb_enq_resp.json()["id"]

    # Concurrent overlap enquiry created by Customer 2 before approval
    overlap_enq_resp = await client.post(
        "/api/v1/portal/enquiries/rental",
        headers=c2_hdr,
        json={"vehicle_id": dxb_veh_id, "start_date": s_date, "end_date": e_date},
    )
    assert overlap_enq_resp.status_code == 201
    overlap_enq_id = overlap_enq_resp.json()["id"]

    # Service enquiry assigned to SHJ-IND (Reem's scope)
    shj_srv_resp = await client.post(
        "/api/v1/portal/enquiries/service",
        headers=c1_hdr,
        json={
            "branch_id": str(shj_branch.id),
            "service_type": "SRV-BRAKE-SERVICE",
            "vehicle_make": "Lexus",
            "vehicle_model": "ES 350",
            "vehicle_year": 2022,
            "vehicle_plate": "SHJ-B-22110",
            "preferred_date": (date.today() + timedelta(days=8)).isoformat(),
        },
    )
    assert shj_srv_resp.status_code == 201
    shj_srv_id = shj_srv_resp.json()["id"]

    # Rental enquiry on ANAT vehicle (inside Reem's company/branch scope)
    if anat_veh.mulkiya_expiry < date.today() + timedelta(days=20):
        anat_veh.mulkiya_expiry = date.today() + timedelta(days=120)
    if anat_veh.insurance_expiry < date.today() + timedelta(days=20):
        anat_veh.insurance_expiry = date.today() + timedelta(days=120)
    await db_session.commit()

    anat_rental_resp = await client.post(
        "/api/v1/portal/enquiries/rental",
        headers=c2_hdr,
        json={
            "vehicle_id": str(anat_veh.id),
            "start_date": (date.today() + timedelta(days=14)).isoformat(),
            "end_date": (date.today() + timedelta(days=16)).isoformat(),
        },
    )
    assert anat_rental_resp.status_code == 201
    anat_rental_id = anat_rental_resp.json()["id"]

    tariq_hdr = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    khalid_hdr = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")
    reem_hdr = await login_and_get_headers(client, "reem.almansoori@alnoor.ae", "Sharjah123!")
    omar_hdr = await login_and_get_headers(client, "omar.alketbi@alnoor.ae", "Audit123!")

    # Auditor (portal:read only): allowed to read/export CSV, forbidden to approve/decline
    assert (await client.get("/api/v1/customer-desk/enquiries", headers=omar_hdr)).status_code == 200
    assert (await client.get("/api/v1/customer-desk/enquiries/export/csv", headers=omar_hdr)).status_code == 200
    assert (await client.post(f"/api/v1/customer-desk/enquiries/{dxb_enq_id}/approve", headers=omar_hdr)).status_code == 403

    # Branch Manager Khalid (DXB-HQ): sees DXB enquiry, CANNOT access SHJ/ANAT enquiry
    khalid_list = (await client.get("/api/v1/customer-desk/enquiries", headers=khalid_hdr)).json()
    assert dxb_enq_id in {e["id"] for e in khalid_list["items"]}
    assert shj_srv_id not in {e["id"] for e in khalid_list["items"]}
    assert (await client.get(f"/api/v1/customer-desk/enquiries/{shj_srv_id}", headers=khalid_hdr)).status_code == 404

    # Khalid approves DXB rental -> creates reserved RentalContract
    approve_1 = await client.post(f"/api/v1/customer-desk/enquiries/{dxb_enq_id}/approve", headers=khalid_hdr, json={})
    assert approve_1.status_code == 200, approve_1.text
    assert approve_1.json()["idempotent"] is False
    contract_id = approve_1.json()["enquiry"]["created_contract_id"]
    assert contract_id
    contract = await db_session.scalar(select(RentalContract).where(RentalContract.id == contract_id))
    assert contract is not None and contract.status == "reserved"

    # Re-approving same enquiry is strictly idempotent
    approve_repeat = await client.post(f"/api/v1/customer-desk/enquiries/{dxb_enq_id}/approve", headers=khalid_hdr, json={})
    assert approve_repeat.status_code == 200
    assert approve_repeat.json()["idempotent"] is True

    # Approving overlapping Customer 2 enquiry on same vehicle/dates is blocked (409)
    overlap_approve = await client.post(
        f"/api/v1/customer-desk/enquiries/{overlap_enq_id}/approve", headers=khalid_hdr, json={}
    )
    assert overlap_approve.status_code == 409
    assert overlap_approve.json()["error"]["code"] == "VEHICLE_DATE_OVERLAP"

    # Operations Supervisor Reem: forbidden from approving rental enquiry (403), allowed to approve service (200)
    reem_rental = await client.post(
        f"/api/v1/customer-desk/enquiries/{anat_rental_id}/approve", headers=reem_hdr, json={}
    )
    assert reem_rental.status_code == 403
    assert reem_rental.json()["error"]["code"] == "PERMISSION_DENIED"

    reem_srv = await client.post(
        f"/api/v1/customer-desk/enquiries/{shj_srv_id}/approve", headers=reem_hdr, json={}
    )
    assert reem_srv.status_code == 200, reem_srv.text
    job_id = reem_srv.json()["enquiry"]["created_job_card_id"]
    assert job_id
    job = await db_session.scalar(select(WorkshopJobCard).where(WorkshopJobCard.id == job_id))
    assert job is not None and job.status == "scheduled" and job.vehicle_id is None

    # Dashboard summary & CRM analytics include enquiry counters & funnel
    dash = await client.get("/api/v1/dashboard/summary", headers=tariq_hdr)
    assert dash.status_code == 200
    assert "open_enquiries_count" in dash.json()
    crm_an = await client.get("/api/v1/analytics/crm", headers=tariq_hdr)
    assert crm_an.status_code == 200
    stages = {item["stage"] for item in crm_an.json().get("enquiry_funnel", [])}
    assert {"Submitted", "Approved", "Contract / Booked"}.issubset(stages)


@pytest.mark.asyncio
async def test_release_22_assistant_en_ar_and_human_handoff(client: AsyncClient):
    rate_limiter.reset()
    tok = (await _portal_login(client, f"chat-{uuid4().hex[:6]}@example.ae", "Mariam Assistant"))["access_token"]
    hdr = {"Authorization": f"Bearer {tok}"}

    cases = [
        ("Show available SUVs for rent", "en", "available_cars"),
        ("ما هي السيارات المتوفرة للايجار؟", "ar", "available_cars"),
        ("What workshop oil filter service do you offer?", "en", "services_prices"),
        ("ما هي خدمات ورشة الصيانة وتغيير الزيت؟", "ar", "services_prices"),
        ("What are your daily rental rates and 5% VAT deposit?", "en", "prices_quotes"),
        ("What documents are required to rent?", "en", "rental_documents"),
        ("ما هي الأوراق المطلوبة؟", "ar", "rental_documents"),
    ]
    for msg, exp_lang, exp_intent in cases:
        resp = await client.post(
            "/api/v1/portal/chat",
            headers=hdr,
            json={"message": msg, "session_id": "test-chat", "language": "auto"},
        )
        assert resp.status_code == 200, resp.text
        msgs = resp.json()
        assert len(msgs) == 2
        bot = msgs[1]
        assert bot["language"] == exp_lang
        assert bot["intent"] == exp_intent
        assert len(bot["content"]) > 10

    # Talk to a human creates a general enquiry with transcript visible to Customer Desk
    handoff = await client.post(
        "/api/v1/portal/chat",
        headers=hdr,
        json={"message": "Talk to a human please", "session_id": "test-chat", "language": "en"},
    )
    assert handoff.status_code == 200
    assert handoff.json()[1]["intent"] == "human_handoff"

    enqs = (await client.get("/api/v1/portal/enquiries", headers=hdr)).json()
    general_enqs = [e for e in enqs if e["enquiry_type"] == "general"]
    assert general_enqs
    assert "Assistant Handoff Transcript:" in (general_enqs[0]["notes"] or "")


@pytest.mark.asyncio
async def test_release_22_demo_reset_endpoint_and_rate_limits(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
):
    rate_limiter.reset()

    # 1. Missing configured DEMO_RESET_TOKEN -> 503
    monkeypatch.setattr(
        "app.api.v1.admin.get_settings",
        lambda: SimpleNamespace(DEMO_RESET_TOKEN=None),
    )
    r503 = await client.post("/api/v1/admin/demo/reset", headers={"X-Demo-Reset-Token": "abc"})
    assert r503.status_code == 503

    # 2. Wrong header -> 403
    monkeypatch.setattr(
        "app.api.v1.admin.get_settings",
        lambda: SimpleNamespace(DEMO_RESET_TOKEN="secret-reset-token-123"),
    )
    r403 = await client.post("/api/v1/admin/demo/reset", headers={"X-Demo-Reset-Token": "wrong"})
    assert r403.status_code == 403

    # 3. Valid token prunes rows older than 7 days and re-seeds cleanly
    old_cust = PortalCustomer(
        email=f"old-{uuid4().hex[:6]}@example.invalid",
        name="Old Guest",
        created_at=datetime.now(UTC) - timedelta(days=10),
        last_login_at=datetime.now(UTC) - timedelta(days=10),
    )
    db_session.add(old_cust)
    await db_session.flush()
    old_id = old_cust.id
    old_garage = PortalGarageVehicle(
        customer_id=old_id,
        make="Honda",
        model="Civic",
        year=2020,
        plate_number="DXB-Z-99911",
        mulkiya_expiry=date.today() + timedelta(days=30),
        insurance_expiry=date.today() + timedelta(days=30),
        created_at=datetime.now(UTC) - timedelta(days=9),
    )
    db_session.add(old_garage)
    await db_session.commit()

    r200 = await client.post(
        "/api/v1/admin/demo/reset",
        headers={"X-Demo-Reset-Token": "secret-reset-token-123"},
    )
    assert r200.status_code == 200, r200.text
    assert r200.json()["deleted"]["garage_vehicles"] >= 1
    assert await db_session.scalar(select(PortalCustomer).where(PortalCustomer.id == old_id)) is None

    # 4. Rate limit on /portal/login (15/min)
    rate_limiter.reset()
    statuses = []
    for i in range(16):
        r = await client.post("/api/v1/portal/login", json={"email": f"rl-{i}-{uuid4().hex[:4]}@example.ae"})
        statuses.append(r.status_code)
    assert 429 in statuses
    rate_limiter.reset()


@pytest.mark.asyncio
async def test_release_22_enquiry_volume_caps_and_cleanup(
    client: AsyncClient,
    db_session: AsyncSession,
):
    rate_limiter.reset()
    c1 = await _portal_login(client, f"cap1-{uuid4().hex[:6]}@example.ae", "Cap 1")
    c2 = await _portal_login(client, f"cap2-{uuid4().hex[:6]}@example.ae", "Cap 2")
    h1 = {"Authorization": f"Bearer {c1['access_token']}"}
    h2 = {"Authorization": f"Bearer {c2['access_token']}"}

    # Clear prior test IP-stamped enquiries so cap assertions measure exact deterministic 20/customer & 30/IP limits
    prior_ids = list(
        (await db_session.scalars(select(PortalEnquiry.id).where(PortalEnquiry.submitted_ip.isnot(None)))).all()
    )
    if prior_ids:
        await db_session.execute(delete(PortalEnquiryEvent).where(PortalEnquiryEvent.enquiry_id.in_(prior_ids)))
        await db_session.execute(delete(PortalEnquiry).where(PortalEnquiry.id.in_(prior_ids)))
        await db_session.commit()

    # Customer 1 hits 20 open enquiries cap
    for idx in range(20):
        if idx % 10 == 0:
            rate_limiter.reset()
        r = await client.post("/api/v1/portal/enquiries/general", headers=h1, json={"notes": f"Cap check {idx}"})
        assert r.status_code == 201, r.text

    rate_limiter.reset()
    r21 = await client.post("/api/v1/portal/enquiries/general", headers=h1, json={"notes": "Over customer cap"})
    assert r21.status_code == 429
    assert r21.json()["error"]["code"] == "CUSTOMER_ENQUIRY_CAP"

    # Customer 2 adds 10 more enquiries from the same IP -> reaches 30/IP/day cap, 31st blocked
    for idx in range(10):
        r = await client.post("/api/v1/portal/enquiries/general", headers=h2, json={"notes": f"IP check {idx}"})
        assert r.status_code == 201, r.text
    rate_limiter.reset()
    r31 = await client.post("/api/v1/portal/enquiries/general", headers=h2, json={"notes": "Over IP daily cap"})
    assert r31.status_code == 429
    assert r31.json()["error"]["code"] == "IP_DAILY_ENQUIRY_CAP"

    # Cleanup test rows so test DB stays under IP cap cleanly
    cust_ids = [c1["customer"]["id"], c2["customer"]["id"]]
    enq_ids = list((await db_session.scalars(select(PortalEnquiry.id).where(PortalEnquiry.customer_id.in_(cust_ids)))).all())
    if enq_ids:
        await db_session.execute(delete(PortalEnquiryEvent).where(PortalEnquiryEvent.enquiry_id.in_(enq_ids)))
        await db_session.execute(delete(PortalEnquiry).where(PortalEnquiry.id.in_(enq_ids)))
    await db_session.execute(delete(PortalChatMessage).where(PortalChatMessage.customer_id.in_(cust_ids)))
    await db_session.execute(delete(PortalCustomer).where(PortalCustomer.id.in_(cust_ids)))
    await db_session.commit()
    rate_limiter.reset()
