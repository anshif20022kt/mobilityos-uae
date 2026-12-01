import math

import pytest
from httpx import AsyncClient

from app.modules.analytics.analytics_engine.statistics import (
    compute_correlation_matrix,
    compute_descriptive_stats,
    compute_linear_regression,
    compute_moving_averages,
    compute_pareto_analysis,
    detect_anomalies,
)
from tests.conftest import login_and_get_headers


def test_statistical_engine_calculations():
    vals = [10.0, 20.0, 30.0, 40.0, 50.0]
    desc = compute_descriptive_stats(vals, "metric")
    assert desc.count == 5
    assert desc.mean == 30.0
    assert desc.median == 30.0
    assert math.isclose(desc.std_dev, 15.811, rel_tol=1e-2)
    assert desc.iqr == 20.0

    corr = compute_correlation_matrix({"x": [1, 2, 3, 4], "y": [2, 4, 6, 8], "neg": [8, 6, 4, 2]})
    assert corr[0]["y"] == 1.0
    assert corr[0]["neg"] == -1.0

    reg = compute_linear_regression(["p1", "p2", "p3", "p4"], [1, 2, 3, 4], [3, 5, 7, 9], "x", "y")
    assert math.isclose(reg.slope, 2.0, abs_tol=1e-4)
    assert math.isclose(reg.intercept, 1.0, abs_tol=1e-4)
    assert math.isclose(reg.r_squared, 1.0, abs_tol=1e-4)

    ma = compute_moving_averages(["m1", "m2", "m3", "m4"], [10, 20, 30, 40], window=2)
    assert ma[2]["sma"] == 25.0
    assert ma[3]["sma"] == 35.0

    pareto = compute_pareto_analysis(["A", "B", "C"], [10, 80, 10])
    assert pareto[0].label == "B"
    assert pareto[0].share_pct == 80.0
    assert pareto[0].vital_few is True

    anomalies = detect_anomalies(
        ["d1", "d2", "d3", "d4", "d5", "d6", "d7"],
        [100.0, 102.0, 99.0, 101.0, 100.0, 98.0, 260.0],
    )
    assert anomalies[-1].is_anomaly is True
    assert anomalies[-1].z_score > 1.75


@pytest.mark.asyncio
async def test_analytics_requires_auth_and_enforces_tenant_isolation(client: AsyncClient):
    unauth = await client.get("/api/v1/analytics/overview")
    assert unauth.status_code == 401

    tariq_headers = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    companies_resp = await client.get("/api/v1/companies", headers=tariq_headers)
    anfl_id = next(c["id"] for c in companies_resp.json() if c["code"] == "ANFL")
    branches_resp = await client.get("/api/v1/branches", headers=tariq_headers)
    auh_branch_id = next(b["id"] for b in branches_resp.json() if b["code"] == "AUH-01")

    # Khalid belongs ONLY to ANPM and ONLY DXB-HQ
    khalid_headers = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")
    overview = await client.get("/api/v1/analytics/overview", headers=khalid_headers)
    assert overview.status_code == 200
    data = overview.json()
    assert data["meta"]["allowed_branch_codes"] == ["DXB-HQ"]
    assert [c["company_code"] for c in data["company_comparison"]] == ["ANPM"]
    assert [b["branch_code"] for b in data["branch_comparison"]] == ["DXB-HQ"]

    # Cross-company header injection blocked with 403
    cross_co = await client.get(
        "/api/v1/analytics/fleet",
        headers={**khalid_headers, "X-Company-Id": anfl_id},
    )
    assert cross_co.status_code == 403

    # Sibling branch AUH-01 header injection blocked with 403
    cross_br = await client.get(
        "/api/v1/analytics/finance",
        headers={**khalid_headers, "X-Branch-Id": auh_branch_id},
    )
    assert cross_br.status_code == 403


@pytest.mark.asyncio
async def test_analytics_endpoints_date_filters_lab_and_csv_export(client: AsyncClient):
    tariq_headers = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")

    # Business, Fleet, CRM, Finance, Predictive with explicit date window
    params = "?date_from=2026-06-01&date_to=2026-11-30"
    for path in [
        f"/api/v1/analytics/overview{params}",
        f"/api/v1/analytics/fleet{params}",
        f"/api/v1/analytics/crm{params}",
        f"/api/v1/analytics/finance{params}",
        f"/api/v1/analytics/predictive{params}",
    ]:
        resp = await client.get(path, headers=tariq_headers)
        assert resp.status_code == 200, f"{path} failed: {resp.text}"
        body = resp.json()
        assert body["meta"]["date_from"] == "2026-06-01"
        assert body["meta"]["date_to"] == "2026-11-30"

    # Finance boundary transparency
    fin = (await client.get(f"/api/v1/analytics/finance{params}", headers=tariq_headers)).json()
    assert "Odoo" in fin["provenance"]["accounting_boundary_note"]

    # Statistical Lab on live PostgreSQL dataset + synthetic benchmark dataset
    lab_live = await client.post(
        "/api/v1/analytics/lab/analyze",
        headers=tariq_headers,
        json={"dataset": "live_organization_telemetry", "moving_average_window": 3},
    )
    assert lab_live.status_code == 200
    assert lab_live.json()["provenance"]["origin"] == "live_postgresql"
    assert len(lab_live.json()["descriptive_stats"]) >= 3

    lab_demo = await client.post(
        "/api/v1/analytics/lab/analyze",
        headers=tariq_headers,
        json={
            "dataset": "demo_branch_financials",
            "x_variable": "revenue_aed",
            "y_variable": "net_vat_aed",
            "moving_average_window": 3,
        },
    )
    assert lab_demo.status_code == 200
    assert lab_demo.json()["regression"]["r_squared"] > 0.9

    # Export CSV allowed for authorized executive and audited
    csv_resp = await client.get("/api/v1/analytics/export/csv?section=fleet", headers=tariq_headers)
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.headers["content-type"]
    assert "DXB-HQ" in csv_resp.text

    audit_check = await client.get(
        "/api/v1/audit-logs?action=analytics:csv_exported",
        headers=tariq_headers,
    )
    assert audit_check.status_code == 200
    assert audit_check.json()["total"] >= 1

    # Export CSV denied for operations_supervisor (lacks analytics:export)
    reem_headers = await login_and_get_headers(client, "reem.almansoori@alnoor.ae", "Sharjah123!")
    reem_read = await client.get("/api/v1/analytics/fleet", headers=reem_headers)
    assert reem_read.status_code == 200
    reem_export = await client.get("/api/v1/analytics/export/csv?section=fleet", headers=reem_headers)
    assert reem_export.status_code == 403
