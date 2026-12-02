from datetime import date, timedelta

import pytest
from httpx import AsyncClient

from tests.conftest import login_and_get_headers


@pytest.mark.asyncio
async def test_release_13_hr_uae_compliance_and_wps(client: AsyncClient):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    omar = await login_and_get_headers(client, "omar.alketbi@alnoor.ae", "Audit123!")

    # Auditor can read HR summary & EOSB, cannot mutate
    summary = await client.get("/api/v1/hr/summary", headers=omar)
    assert summary.status_code == 200
    assert summary.json()["total_employees"] >= 3

    # Onboard new UAE Emirati employee
    emp_resp = await client.post(
        "/api/v1/hr/employees",
        headers=tariq,
        json={
            "employee_code": "UAE-EMP-999",
            "full_name": "Mariam Al Ketbi",
            "nationality": "UAE",
            "is_emirati": True,
            "job_title": "Fleet Compliance Specialist",
            "contract_type": "unlimited",
            "contract_start": (date.today() - timedelta(days=800)).isoformat(),
            "basic_salary_aed": 16000.0,
            "allowances_aed": 6000.0,
            "emirates_id_no": "784-1994-8820194-2",
            "emirates_id_expiry": (date.today() + timedelta(days=365)).isoformat(),
            "bank_iban": "AE480260001015522019999",
            "wps_routing_code": "2026101",
        },
    )
    assert emp_resp.status_code == 201, emp_resp.text
    emp_id = emp_resp.json()["id"]

    # EOSB calculation (>2 years service)
    eosb = await client.get(f"/api/v1/hr/employees/{emp_id}/eosb", headers=tariq)
    assert eosb.status_code == 200
    assert eosb.json()["estimated_gratuity_aed"] > 20000.0

    # Prepare WPS SIF payroll (201 on new period, 200 if already seeded for current month)
    wps_resp = await client.post(
        "/api/v1/hr/payroll-runs/prepare",
        headers=tariq,
        json={"period_month": "2027-02"},
    )
    assert wps_resp.status_code == 201
    assert wps_resp.json()["wps_validation_status"] == "ready_for_submission"

    # Auditor blocked from payroll preparation
    aud_wps = await client.post(
        "/api/v1/hr/payroll-runs/prepare",
        headers=omar,
        json={"period_month": "2026-12"},
    )
    assert aud_wps.status_code == 403
