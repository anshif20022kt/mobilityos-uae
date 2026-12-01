import pytest
from httpx import AsyncClient

from tests.conftest import login_and_get_headers


@pytest.mark.asyncio
async def test_release_15_ai_agents_rbac_rag_ml_and_integrations(client: AsyncClient):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    reem = await login_and_get_headers(client, "reem.almansoori@alnoor.ae", "Sharjah123!")

    agents = (await client.get("/api/v1/ai/agents", headers=tariq)).json()
    assert len(agents) == 6

    # Finance Agent invocation creates human approval request for overdue invoice, never auto-pays
    fin_run = await client.post(
        "/api/v1/ai/agents/invoke",
        headers=tariq,
        json={"agent_id": "finance_accounting", "prompt": "Review overdue invoices and VAT rules", "propose_approval_action": True},
    )
    assert fin_run.status_code == 200, fin_run.text
    run_body = fin_run.json()
    assert run_body["status"] == "awaiting_approval"
    assert run_body["approval_request_id"] is not None
    assert len(run_body["citations"]) >= 1

    # Operations supervisor (Reem) lacks finance:read -> blocked from Finance Agent with 403
    reem_fin = await client.post(
        "/api/v1/ai/agents/invoke",
        headers=reem,
        json={"agent_id": "finance_accounting", "prompt": "Check overdue invoices"},
    )
    assert reem_fin.status_code == 403

    # Predictive ML suite on live scoped entities
    ml = await client.get("/api/v1/ai/ml-models", headers=tariq)
    assert ml.status_code == 200
    assert len(ml.json()["maintenance_risk"]) >= 1

    # SAP & Odoo Enterprise Connectors in honest sandbox_mode
    connectors = (await client.get("/api/v1/integrations/connectors", headers=tariq)).json()
    sap_conn = next(c for c in connectors if c["provider"] == "sap")
    hc = await client.post(f"/api/v1/integrations/connectors/{sap_conn['id']}/health-check", headers=tariq)
    assert hc.status_code == 200
    assert hc.json()["status"] == "sandbox_mode"
