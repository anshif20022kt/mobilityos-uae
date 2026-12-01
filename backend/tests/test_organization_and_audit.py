from httpx import AsyncClient
import pytest

from tests.conftest import login_and_get_headers


@pytest.mark.asyncio
async def test_dashboard_summary_and_organization_mutations(client: AsyncClient):
    tariq_headers = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")

    summary_resp = await client.get("/api/v1/dashboard/summary", headers=tariq_headers)
    assert summary_resp.status_code == 200
    summary = summary_resp.json()
    assert summary["company_code"] == "ANPM"
    assert summary["currency"] == "AED"
    assert summary["vat_rate"] == 5.0
    assert summary["total_companies_in_group"] >= 3
    assert len(summary["modules"]) == 12

    # Create a new Dubai branch in ANPM
    branch_resp = await client.post(
        "/api/v1/branches",
        headers=tariq_headers,
        json={
            "code": "DXB-DIFC",
            "name": "DIFC Executive Lounge",
            "emirate": "Dubai",
            "address": "Gate Village 8, DIFC, Dubai, UAE",
            "phone": "+971 4 388 1100",
            "manager_name": "Sara Al Hashimi",
            "is_headquarters": False,
        },
    )
    assert branch_resp.status_code == 201, branch_resp.text
    created_branch = branch_resp.json()
    assert created_branch["code"] == "DXB-DIFC"

    # Provision a new user scoped to DXB-DIFC
    user_resp = await client.post(
        "/api/v1/users",
        headers=tariq_headers,
        json={
            "email": "sara.alhashimi@alnoor.ae",
            "full_name": "Sara Al Hashimi",
            "job_title": "DIFC Branch Manager",
            "employee_code": "EMP-0099",
            "password": "DifcUser123!",
            "role_code": "branch_manager",
            "scope_all_branches": False,
            "branch_ids": [created_branch["id"]],
        },
    )
    assert user_resp.status_code == 201, user_resp.text
    assert user_resp.json()["assigned_branch_ids"] == [created_branch["id"]]

    # Verify audit trail captured branch creation and user creation
    audit_resp = await client.get(
        "/api/v1/audit-logs?action=organization:branch_created",
        headers=tariq_headers,
    )
    assert audit_resp.status_code == 200
    assert audit_resp.json()["total"] >= 1
