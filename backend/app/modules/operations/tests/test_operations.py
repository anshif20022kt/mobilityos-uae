from datetime import date, timedelta

import pytest
from httpx import AsyncClient

from tests.conftest import login_and_get_headers


@pytest.mark.asyncio
async def test_release_12_connected_workflows_and_branch_isolation(client: AsyncClient):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    khalid = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")

    # CRM 360 & branch isolation (Khalid only sees DXB-HQ customer, not AUH-01 customer)
    k_custs = (await client.get("/api/v1/crm/customers", headers=khalid)).json()
    assert len(k_custs) >= 1
    assert all(c["emirate"] == "Dubai" for c in k_custs)

    c_id = k_custs[0]["id"]
    c360 = await client.get(f"/api/v1/crm/customers/{c_id}/360", headers=khalid)
    assert c360.status_code == 200
    assert c360.json()["customer"]["id"] == c_id

    # Fleet available vehicle -> Rental Contract create -> extend -> return -> invoice created
    vehicles = (await client.get("/api/v1/fleet/vehicles", headers=khalid)).json()
    avail_veh = next(v for v in vehicles if v["status"] == "available")

    start_dt = date.today()
    end_dt = start_dt + timedelta(days=4)
    cnt_resp = await client.post(
        "/api/v1/rentals/contracts",
        headers=khalid,
        json={
            "customer_id": c_id,
            "vehicle_id": avail_veh["id"],
            "driver_name": "Zayed Al Maktoum",
            "driver_license_no": "DXB-DL-88120",
            "start_date": start_dt.isoformat(),
            "end_date": end_dt.isoformat(),
            "deposit_aed": 2500.0,
        },
    )
    assert cnt_resp.status_code == 201, cnt_resp.text
    contract = cnt_resp.json()
    assert contract["status"] == "active"

    ext_resp = await client.post(
        f"/api/v1/rentals/contracts/{contract['id']}/extend",
        headers=khalid,
        json={"new_end_date": (end_dt + timedelta(days=2)).isoformat()},
    )
    assert ext_resp.status_code == 200
    assert float(ext_resp.json()["vat_amount_aed"]) > 0

    ret_resp = await client.post(
        f"/api/v1/rentals/contracts/{contract['id']}/return",
        headers=khalid,
        json={"return_notes": "Clean return", "extra_charges_aed": 100.0},
    )
    assert ret_resp.status_code == 200
    assert ret_resp.json()["status"] == "completed"

    # Finance payment + bank reconcile + Odoo boundary check
    fin_sum = (await client.get("/api/v1/finance/summary", headers=tariq)).json()
    assert fin_sum["odoo_system_of_record"]["mode"] == "sandbox_disconnected"

    invs = (await client.get("/api/v1/finance/invoices", headers=tariq)).json()
    open_inv = next(i for i in invs if i["status"] in ("issued", "partially_paid", "overdue"))
    pmt_resp = await client.post(
        f"/api/v1/finance/invoices/{open_inv['id']}/payments",
        headers=tariq,
        json={"amount_aed": 500.0, "method": "bank_transfer", "reference_no": "FAB-TEST-101"},
    )
    assert pmt_resp.status_code == 201
    pmt_id = pmt_resp.json()["id"]
    rec_resp = await client.post(f"/api/v1/finance/payments/{pmt_id}/reconcile", headers=tariq)
    assert rec_resp.status_code == 200 and rec_resp.json()["reconciled"] is True

    sync_resp = await client.post(f"/api/v1/finance/invoices/{open_inv['id']}/sync-odoo", headers=tariq)
    assert sync_resp.status_code == 200
    assert sync_resp.json()["odoo_connected"] is False

    # Workshop job card -> QA completion restores vehicle availability
    jc_resp = await client.post(
        "/api/v1/workshop/jobs",
        headers=tariq,
        json={
            "vehicle_id": avail_veh["id"],
            "technician_name": "Bilal Al Zaabi",
            "appointment_date": date.today().isoformat(),
            "issue_description": "Brake pad inspection and wheel alignment",
            "labor_hours": 3.0,
            "labor_cost_aed": 600.0,
            "parts_cost_aed": 950.0,
        },
    )
    assert jc_resp.status_code == 201
    jc_id = jc_resp.json()["id"]
    qa_resp = await client.patch(
        f"/api/v1/workshop/jobs/{jc_id}",
        headers=tariq,
        json={"status": "completed", "qa_passed": True},
    )
    assert qa_resp.status_code == 200 and qa_resp.json()["qa_passed"] is True

    # Procurement PO -> Approve -> Receive GRN -> Three-Way Match
    sups = (await client.get("/api/v1/procurement/suppliers", headers=tariq)).json()
    po_resp = await client.post(
        "/api/v1/procurement/purchase-orders",
        headers=tariq,
        json={
            "supplier_id": sups[0]["id"],
            "rfq_ref": "RFQ-TEST-01",
            "requisition_notes": "OEM tyres for DXB fleet",
            "subtotal_aed": 10000.0,
        },
    )
    assert po_resp.status_code == 201
    po_id = po_resp.json()["id"]
    assert (await client.post(f"/api/v1/procurement/purchase-orders/{po_id}/approve", headers=tariq)).status_code == 200
    assert (await client.post(f"/api/v1/procurement/purchase-orders/{po_id}/receive-grn", headers=tariq)).status_code == 200
    matched = await client.post(f"/api/v1/procurement/purchase-orders/{po_id}/three-way-match", headers=tariq)
    assert matched.status_code == 200 and matched.json()["three_way_matched"] is True
