from io import BytesIO

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.seed_demo_uae import seed_demo_uae_records
from tests.conftest import login_and_get_headers


@pytest.mark.asyncio
async def test_release_17_seed_idempotency_and_health_version(client: AsyncClient, db_session: AsyncSession):
    live = await client.get("/api/v1/health/live")
    assert live.status_code == 200
    assert live.json()["version"] == "1.8.0"

    first = await seed_demo_uae_records(db_session)
    assert first["customers_added"] >= 1
    assert first["vehicles_added"] >= 1
    assert first["documents_added"] >= 1

    second = await seed_demo_uae_records(db_session)
    assert all(val == 0 for val in second.values()), f"Expected idempotent 0 inserts on second run, got {second}"


@pytest.mark.asyncio
async def test_release_17_documents_upload_samples_and_branch_scoping(client: AsyncClient):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    khalid = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")
    reem = await login_and_get_headers(client, "reem.almansoori@alnoor.ae", "Sharjah123!")

    # Sample catalog & download
    samples_resp = await client.get("/api/v1/documents/samples", headers=khalid)
    assert samples_resp.status_code == 200
    samples = samples_resp.json()
    assert len(samples) >= 5

    dl = await client.get(f"/api/v1/documents/samples/{samples[0]['filename']}", headers=khalid)
    assert dl.status_code == 200
    assert len(dl.content) > 50

    # Non-whitelisted sample blocked
    bad_sample = await client.get("/api/v1/documents/samples/secret_env.txt", headers=khalid)
    assert bad_sample.status_code == 404

    # Invalid file extension rejected cleanly
    bad_ext = await client.post(
        "/api/v1/documents/upload",
        headers=khalid,
        data={"doc_type": "vendor_invoice", "title": "Bad Binary"},
        files={"file": ("malware.exe", BytesIO(b"MZ"), "application/octet-stream")},
    )
    assert bad_ext.status_code == 400

    # Valid DXB-HQ document upload returns enriched response & sorts newest first
    up = await client.post(
        "/api/v1/documents/upload",
        headers=khalid,
        data={
            "doc_type": "vendor_invoice",
            "title": "R17 Dubai Tyres Invoice",
            "ocr_text_hint": "TRN 100234567890003 AED 10500",
        },
        files={"file": ("dxb_tyres.txt", BytesIO(b"Tax Invoice TRN 100234567890003 Total AED 10500"), "text/plain")},
    )
    assert up.status_code == 201, up.text
    created = up.json()
    assert created["branch_code"] == "DXB-HQ"
    assert created["uploaded_by"] == "khalid.alnuaimi@alnoor.ae"
    assert "raw_ocr_text" in created

    khalid_docs = (await client.get("/api/v1/documents", headers=khalid)).json()
    assert khalid_docs[0]["id"] == created["id"]
    assert all(d.get("branch_code") in (None, "DXB-HQ") for d in khalid_docs)

    # Reem belongs to ANAT and must NOT see ANPM DXB-HQ document
    reem_docs = (await client.get("/api/v1/documents", headers=reem)).json()
    assert all(d["id"] != created["id"] for d in reem_docs)

    # Group Executive sees it in ANPM
    tariq_docs = (await client.get("/api/v1/documents", headers=tariq)).json()
    assert any(d["id"] == created["id"] for d in tariq_docs)


@pytest.mark.asyncio
async def test_release_17_uae_validation_wps_dedup_search_notifications_and_ml(client: AsyncClient):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    khalid = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")
    reem = await login_and_get_headers(client, "reem.almansoori@alnoor.ae", "Sharjah123!")

    # UAE TRN & Phone validation
    bad_cust = await client.post(
        "/api/v1/crm/customers",
        headers=khalid,
        json={
            "customer_type": "corporate",
            "name": "Bad TRN Corp",
            "trn": "12345",
            "phone": "+971501234567",
            "emirate": "Dubai",
        },
    )
    assert bad_cust.status_code == 422

    # UAE Plate validation
    bad_veh = await client.post(
        "/api/v1/fleet/vehicles",
        headers=khalid,
        json={
            "vin": "1N4AL3AP1DC199999",
            "plate_number": "INVALID-PLATE",
            "make": "Toyota",
            "model": "Camry",
            "daily_rate_aed": 250,
            "monthly_rate_aed": 5000,
        },
    )
    assert bad_veh.status_code == 422

    # Emirates ID validation on HR
    bad_emp = await client.post(
        "/api/v1/hr/employees",
        headers=tariq,
        json={
            "employee_code": "EMP-BAD-01",
            "full_name": "Test Employee",
            "nationality": "UAE",
            "is_emirati": True,
            "job_title": "Coordinator",
            "join_date": "2025-01-01",
            "basic_salary_aed": 8000,
            "allowances_aed": 2000,
            "emirates_id_no": "999-1990-1234567-1",
            "emirates_id_expiry": "2028-01-01",
        },
    )
    assert bad_emp.status_code == 422

    # WPS Duplicate payroll guard (second call for same period returns 200 duplicate_prevented)
    period = "2028-06"
    p1 = await client.post("/api/v1/hr/payroll-runs/prepare", headers=tariq, json={"period_month": period})
    assert p1.status_code == 201, p1.text
    p2 = await client.post("/api/v1/hr/payroll-runs/prepare", headers=tariq, json={"period_month": period})
    assert p2.status_code == 200, p2.text
    assert p2.json()["duplicate_prevented"] is True

    runs = (await client.get("/api/v1/hr/payroll-runs", headers=tariq)).json()
    assert sum(1 for r in runs if r["period_month"] == period) == 1

    # Global Search RBAC & Tenant Scoping
    unauth_search = await client.get("/api/v1/search?q=DXB")
    assert unauth_search.status_code == 401

    khalid_search = await client.get("/api/v1/search?q=DXB", headers=khalid)
    assert khalid_search.status_code == 200
    assert khalid_search.json()["company_code"] == "ANPM"

    reem_search = await client.get("/api/v1/search?q=SHJ", headers=reem)
    assert reem_search.status_code == 200
    assert reem_search.json()["company_code"] == "ANAT"
    # Reem lacks finance:read so she must receive zero invoice search results
    assert all(r["category"] != "invoice" for r in reem_search.json()["results"])

    # Notification bell endpoint respects RBAC & company boundaries
    reem_notif = await client.get("/api/v1/notifications", headers=reem)
    assert reem_notif.status_code == 200
    assert reem_notif.json()["company_code"] == "ANAT"
    assert all(item["type"] != "overdue_invoice" for item in reem_notif.json()["items"])

    # Trained ML artifacts integration check
    ml_resp = await client.get("/api/v1/ai/ml-models", headers=tariq)
    assert ml_resp.status_code == 200
    ml_body = ml_resp.json()
    assert len(ml_body["maintenance_risk"]) >= 1
