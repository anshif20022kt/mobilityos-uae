from httpx import AsyncClient
import pytest

from tests.conftest import login_and_get_headers


@pytest.mark.asyncio
async def test_unauthenticated_request_rejected(client: AsyncClient):
    resp = await client.get("/api/v1/auth/me")
    assert resp.status_code == 401
    assert resp.json()["error"]["code"] == "AUTHENTICATION_REQUIRED"


@pytest.mark.asyncio
async def test_login_refresh_and_logout_flow(client: AsyncClient):
    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "tariq.almaktoum@alnoor.ae", "password": "Group123!"},
    )
    assert login_resp.status_code == 200
    tokens = login_resp.json()
    assert "access_token" in tokens
    assert "refresh_token" in tokens

    refresh_resp = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert refresh_resp.status_code == 200
    rotated = refresh_resp.json()
    assert rotated["refresh_token"] != tokens["refresh_token"]

    # Old refresh token cannot be reused after rotation
    reuse_resp = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert reuse_resp.status_code == 401

    headers = {"Authorization": f"Bearer {rotated['access_token']}"}
    logout_resp = await client.post(
        "/api/v1/auth/logout",
        headers=headers,
        json={"refresh_token": rotated["refresh_token"]},
    )
    assert logout_resp.status_code == 200


@pytest.mark.asyncio
async def test_cross_company_isolation_enforced(client: AsyncClient):
    # Khalid belongs ONLY to ANPM (Dubai Flagship)
    khalid_headers = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")
    me_resp = await client.get("/api/v1/auth/me", headers=khalid_headers)
    assert me_resp.status_code == 200
    me_data = me_resp.json()
    assert me_data["active_company_code"] == "ANPM"
    assert len(me_data["companies"]) == 1
    assert [b["code"] for b in me_data["companies"][0]["branches"]] == ["DXB-HQ"]

    # Tariq (superadmin) lists all companies to find ANFL's ID
    tariq_headers = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    companies_resp = await client.get("/api/v1/companies", headers=tariq_headers)
    assert companies_resp.status_code == 200
    anfl_id = next(c["id"] for c in companies_resp.json() if c["code"] == "ANFL")

    # Khalid tries to access ANFL via X-Company-Id header -> 403 TENANT_ACCESS_DENIED
    forbidden_resp = await client.get(
        "/api/v1/dashboard/summary",
        headers={**khalid_headers, "X-Company-Id": anfl_id},
    )
    assert forbidden_resp.status_code == 403
    assert forbidden_resp.json()["error"]["code"] == "TENANT_ACCESS_DENIED"


@pytest.mark.asyncio
async def test_branch_level_isolation_enforced(client: AsyncClient):
    # Tariq inspects ANPM branches to locate Abu Dhabi branch AUH-01
    tariq_headers = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    branches_resp = await client.get("/api/v1/branches", headers=tariq_headers)
    assert branches_resp.status_code == 200
    auh_branch_id = next(b["id"] for b in branches_resp.json() if b["code"] == "AUH-01")

    # Khalid (scoped only to DXB-HQ) attempts to query AUH-01 -> 403 BRANCH_ACCESS_DENIED
    khalid_headers = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")
    branch_list = await client.get("/api/v1/branches", headers=khalid_headers)
    assert branch_list.status_code == 200
    assert [b["code"] for b in branch_list.json()] == ["DXB-HQ"]

    denied = await client.get(
        "/api/v1/branches",
        headers={**khalid_headers, "X-Branch-Id": auh_branch_id},
    )
    assert denied.status_code == 403
    assert denied.json()["error"]["code"] == "BRANCH_ACCESS_DENIED"


@pytest.mark.asyncio
async def test_readonly_auditor_cannot_mutate(client: AsyncClient):
    omar_headers = await login_and_get_headers(client, "omar.alketbi@alnoor.ae", "Audit123!")

    # Allowed to read audit logs
    audit_resp = await client.get("/api/v1/audit-logs", headers=omar_headers)
    assert audit_resp.status_code == 200

    # Forbidden from creating a branch or department
    create_dept = await client.post(
        "/api/v1/departments",
        headers=omar_headers,
        json={"code": "SEC99", "name": "Unauthorized Dept"},
    )
    assert create_dept.status_code == 403
    assert create_dept.json()["error"]["code"] == "PERMISSION_DENIED"
