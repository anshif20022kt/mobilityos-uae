import uuid
from datetime import date, timedelta
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.seed_demo_uae import seed_demo_uae_records
from app.models.operations import FleetVehicle, WorkshopJobCard
from app.models.organization import Company
from tests.conftest import login_and_get_headers


@pytest.mark.asyncio
async def test_release_20_seed_demo_uae_idempotent_with_16_plus_uae_cars(db_session: AsyncSession):
    first = await seed_demo_uae_records(db_session)
    second = await seed_demo_uae_records(db_session)
    assert second["vehicles_added"] == 0
    assert second["rentals_added"] == 0

    vehicles = (await db_session.scalars(select(FleetVehicle))).all()
    assert len(vehicles) >= 16
    models = {v.model for v in vehicles}
    for required_fragment in ("Patrol", "Sunny", "Corolla Cross Hybrid", "Tucson", "Model 3"):
        assert any(required_fragment in m for m in models), f"Missing {required_fragment} in {models}"

    # Ensure backfill populated specs on legacy vehicles while preserving rates
    legacy_sedan = next(v for v in vehicles if v.plate_number == "DXB-P-44102")
    assert legacy_sedan.seats is not None and legacy_sedan.fuel_type == "petrol"
    assert first["vehicles_added"] >= 0


@pytest.mark.asyncio
async def test_release_20_available_vehicles_filters_quotes_and_invalid_dates(client: AsyncClient, db_session: AsyncSession):
    await seed_demo_uae_records(db_session)
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")

    start = (date.today() + timedelta(days=1)).isoformat()
    end = (date.today() + timedelta(days=6)).isoformat()  # 5 days

    resp = await client.get(f"/api/v1/rentals/available-vehicles?start={start}&end={end}", headers=tariq)
    assert resp.status_code == 200, resp.text
    payload = resp.json()
    assert payload["total"] >= 4
    assert payload["currency"] == "AED"
    assert payload["vat_rate_pct"] == 5.0

    # Verify derived weekly/monthly + 5% VAT quote on available EV (Tesla Model 3 Performance @ 460/day)
    tesla = next(i for i in payload["items"] if i["plate_number"] == "DXB-E-90011")
    assert tesla["availability_state"] == "available"
    assert tesla["canonical_category"] == "ev"
    assert Decimal(tesla["weekly_rate_aed"]) == Decimal(tesla["daily_rate_aed"]) * 6
    assert Decimal(tesla["monthly_rate_aed"]) == Decimal(tesla["daily_rate_aed"]) * 22
    assert tesla["quote"]["days"] == 5
    assert Decimal(tesla["quote"]["subtotal_aed"]) == Decimal("2300.00")
    assert Decimal(tesla["quote"]["vat_amount_aed"]) == Decimal("115.00")
    assert Decimal(tesla["quote"]["total_aed"]) == Decimal("2415.00")

    # Rented Tesla Model 3 Long Range (CNT-ANPM-20-04 runs through today+6) is rented_until when overlapping
    rented_tesla = next(i for i in payload["items"] if i["plate_number"] == "AUH-11-90022")
    assert rented_tesla["availability_state"] == "rented_until"
    assert rented_tesla["next_available_date"] is not None

    # Searching future dates after CNT-ANPM-20-04 ends makes AUH-11-90022 available!
    future_start = (date.today() + timedelta(days=8)).isoformat()
    future_end = (date.today() + timedelta(days=12)).isoformat()
    future_resp = await client.get(f"/api/v1/rentals/available-vehicles?start={future_start}&end={future_end}&category=ev", headers=tariq)
    assert future_resp.status_code == 200
    future_auh = next(i for i in future_resp.json()["items"] if i["plate_number"] == "AUH-11-90022")
    assert future_auh["availability_state"] == "available"

    # Invalid dates -> 400
    bad1 = await client.get(f"/api/v1/rentals/available-vehicles?start={end}&end={start}", headers=tariq)
    assert bad1.status_code == 400
    too_long_end = (date.today() + timedelta(days=400)).isoformat()
    bad2 = await client.get(f"/api/v1/rentals/available-vehicles?start={start}&end={too_long_end}", headers=tariq)
    assert bad2.status_code == 400
    one_side = await client.get(f"/api/v1/rentals/available-vehicles?start={start}", headers=tariq)
    assert one_side.status_code == 400


@pytest.mark.asyncio
async def test_release_20_workshop_and_expiry_exclusions_and_calendar_and_quote_pdf(client: AsyncClient, db_session: AsyncSession):
    await seed_demo_uae_records(db_session)
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")

    # Lookup ANAT branch + vehicles (SHJ-5-81302 has Mulkiya expiring in +5 days!)
    anat = await db_session.scalar(select(Company).where(Company.code == "ANAT"))
    assert anat is not None
    anat_headers = {**tariq, "X-Company-Id": str(anat.id)}

    start_far = (date.today() + timedelta(days=1)).isoformat()
    end_far = (date.today() + timedelta(days=10)).isoformat()
    anat_resp = await client.get(f"/api/v1/rentals/available-vehicles?start={start_far}&end={end_far}", headers=anat_headers)
    assert anat_resp.status_code == 200
    tucson = next(i for i in anat_resp.json()["items"] if i["plate_number"] == "SHJ-5-81302")
    assert tucson["availability_state"] == "not_rentable"
    assert "Mulkiya" in (tucson["unavailable_reason"] or "")

    # Vehicle with open workshop job card is marked in_workshop
    hiace = next(i for i in anat_resp.json()["items"] if i["plate_number"] == "SHJ-2-77419")
    job = WorkshopJobCard(
        company_id=anat.id,
        branch_id=uuid.UUID(hiace["branch_id"]),
        job_number=f"JOB-TEST-{uuid.uuid4().hex[:6]}",
        vehicle_id=uuid.UUID(hiace["id"]),
        technician_name="Tariq Al Mechanics",
        appointment_date=date.today(),
        issue_description="Brake pad replacement",
        status="in_progress",
    )
    db_session.add(job)
    await db_session.commit()

    anat_resp_after = await client.get(f"/api/v1/rentals/available-vehicles?start={start_far}&end={end_far}", headers=anat_headers)
    hiace_after = next(i for i in anat_resp_after.json()["items"] if i["plate_number"] == "SHJ-2-77419")
    assert hiace_after["availability_state"] == "in_workshop"

    # Cleanup test job card
    await db_session.delete(job)
    await db_session.commit()

    # Check 90-day calendar + Quote PDF on ANPM DXB vehicle
    anpm_resp = await client.get("/api/v1/rentals/available-vehicles", headers=tariq)
    anpm_veh = next(i for i in anpm_resp.json()["items"] if i["plate_number"] == "DXB-E-90011")

    cal_resp = await client.get(f"/api/v1/rentals/vehicles/{anpm_veh['id']}/availability-calendar", headers=tariq)
    assert cal_resp.status_code == 200, cal_resp.text
    assert len(cal_resp.json()["days"]) == 90

    pdf_resp = await client.get(f"/api/v1/rentals/vehicles/{anpm_veh['id']}/quote-pdf", headers=tariq)
    assert pdf_resp.status_code == 200
    assert pdf_resp.headers["content-type"].startswith("application/pdf")
    assert pdf_resp.content[:4] == b"%PDF"


@pytest.mark.asyncio
async def test_release_20_strict_branch_and_company_isolation_and_dashboard_kpi(client: AsyncClient, db_session: AsyncSession):
    await seed_demo_uae_records(db_session)
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    khalid = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")
    reem = await login_and_get_headers(client, "reem.almansoori@alnoor.ae", "Sharjah123!")

    branches = (await client.get("/api/v1/branches", headers=tariq)).json()
    dxb_id = next(b["id"] for b in branches if b["code"] == "DXB-HQ")
    auh_id = next(b["id"] for b in branches if b["code"] == "AUH-01")

    # Khalid strictly sees DXB-HQ only
    k_resp = await client.get("/api/v1/rentals/available-vehicles", headers=khalid)
    assert k_resp.status_code == 200
    assert len(k_resp.json()["items"]) >= 1
    assert {item["branch_code"] for item in k_resp.json()["items"]} == {"DXB-HQ"}

    # Khalid requesting AUH-01 explicitly -> 403
    k_forbidden = await client.get(f"/api/v1/rentals/available-vehicles?branch_id={auh_id}", headers=khalid)
    assert k_forbidden.status_code == 403

    # Unknown branch UUID never causes 500
    k_unknown = await client.get(f"/api/v1/rentals/available-vehicles?branch_id={uuid.uuid4()}", headers=khalid)
    assert k_unknown.status_code == 403

    # Khalid cannot access AUH vehicle calendar or quote-pdf
    auh_veh_resp = await client.get(f"/api/v1/rentals/available-vehicles?branch_id={auh_id}", headers=tariq)
    auh_veh_id = auh_veh_resp.json()["items"][0]["id"]
    assert (await client.get(f"/api/v1/rentals/vehicles/{auh_veh_id}/availability-calendar", headers=khalid)).status_code == 404
    assert (await client.get(f"/api/v1/rentals/vehicles/{auh_veh_id}/quote-pdf", headers=khalid)).status_code == 404

    # Reem sees strictly SHJ-IND and AJM-01 in ANAT
    r_resp = await client.get("/api/v1/rentals/available-vehicles", headers=reem)
    assert r_resp.status_code == 200
    assert {item["branch_code"] for item in r_resp.json()["items"]}.issubset({"SHJ-IND", "AJM-01"})

    # Dashboard summary respects branch scope for available_vehicles_now
    t_dash = (await client.get("/api/v1/dashboard/summary", headers=tariq)).json()
    k_dash = (await client.get("/api/v1/dashboard/summary", headers=khalid)).json()
    assert t_dash["total_vehicles_in_scope"] > k_dash["total_vehicles_in_scope"]
    assert k_dash["total_vehicles_in_scope"] == k_resp.json()["total"]
    assert k_dash["available_vehicles_now"] == k_resp.json()["available_count"]
    assert dxb_id is not None
