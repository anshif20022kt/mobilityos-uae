from pathlib import Path

import pytest
from httpx import AsyncClient

from tests.conftest import login_and_get_headers


@pytest.mark.asyncio
async def test_release_19_audit_filters_enforce_branch_isolation(client: AsyncClient):
    """DXB-HQ manager must not retrieve AUH-01 audit logs even when querying filters."""
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    khalid = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")

    branches = (await client.get("/api/v1/branches", headers=tariq)).json()
    auh_id = next(b["id"] for b in branches if b["code"] == "AUH-01")
    dxb_id = next(b["id"] for b in branches if b["code"] == "DXB-HQ")
    tariq_auh = {**tariq, "X-Branch-Id": auh_id}

    # Generate an AUH-01 scoped audit event from Tariq
    inv_resp = await client.post(
        "/api/v1/finance/invoices",
        headers=tariq_auh,
        json={"invoice_type": "customer_invoice", "due_date": "2027-02-01", "subtotal_aed": 1200},
    )
    assert inv_resp.status_code in (200, 201), inv_resp.text

    # Tariq scoped to AUH-01 sees AUH-01 logs
    auh_logs = await client.get("/api/v1/audit-logs?module=finance", headers=tariq_auh)
    assert auh_logs.status_code == 200
    assert any(item["branch_id"] == auh_id for item in auh_logs.json()["items"])

    # Khalid (DXB-HQ only) querying the same filter must NEVER receive AUH-01 logs
    khalid_logs = await client.get("/api/v1/audit-logs?module=finance&status=success", headers=khalid)
    assert khalid_logs.status_code == 200
    for item in khalid_logs.json()["items"]:
        assert item["branch_id"] != auh_id
        if item["branch_id"] is not None:
            assert item["branch_id"] == dxb_id


def test_release_19_ci_workflow_and_readme_portfolio_sections():
    repo_root = Path(__file__).resolve().parents[2]
    ci_yml = (repo_root / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "push:" in ci_yml
    assert "pull_request:" in ci_yml
    assert "ruff check" in ci_yml
    assert "pytest" in ci_yml
    assert "npm run build" in ci_yml
    assert "npm test" in ci_yml

    readme = (repo_root / "README.md").read_text(encoding="utf-8")
    assert "```mermaid" in readme
    assert "docs/screenshots/" in readme
    assert "actions/workflows/ci.yml/badge.svg" in readme
