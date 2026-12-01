import hashlib
import hmac
import json

import pytest
from httpx import AsyncClient

from app.core.config import get_settings
from tests.conftest import login_and_get_headers


@pytest.mark.asyncio
async def test_release_14_ocr_documents_and_signed_automation(client: AsyncClient):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")

    # Upload invoice text triggering OCR extraction + PO mismatch detection against PO-2026-0412 (total 25200)
    sample_content = b"TAX INVOICE VINV-9901\nPO-2026-0412\nSUBTOTAL AED 25000.00\nVAT 5% AED 1250.00\nTOTAL AED 26250.00"
    up_resp = await client.post(
        "/api/v1/documents/upload",
        headers=tariq,
        data={"doc_type": "vendor_invoice", "title": "Uploaded Vendor Invoice Test"},
        files={"file": ("test_invoice.txt", sample_content, "text/plain")},
    )
    assert up_resp.status_code == 201, up_resp.text
    doc_data = up_resp.json()
    assert doc_data["extracted_fields"]["invoice_number"] == "VINV-9901"
    assert doc_data["status"] == "mismatch_flagged"
    assert len(doc_data["mismatches"]) == 1

    ver_resp = await client.post(f"/api/v1/documents/{doc_data['id']}/verify", headers=tariq)
    assert ver_resp.status_code == 200 and ver_resp.json()["status"] == "verified"

    # Trigger workflow requiring human approval -> ApprovalRequest -> approve
    wfs = (await client.get("/api/v1/automation/workflows", headers=tariq)).json()
    wf_app = next(w for w in wfs if w["requires_human_approval"])
    trig = await client.post(
        f"/api/v1/automation/workflows/{wf_app['id']}/trigger",
        headers=tariq,
        json={"payload": {"invoice_number": "INV-TEST-01"}},
    )
    assert trig.status_code == 200 and trig.json()["status"] == "awaiting_approval"

    approvals = (await client.get("/api/v1/automation/approvals", headers=tariq)).json()
    pending = next(a for a in approvals if a["status"] == "pending")
    dec = await client.post(
        f"/api/v1/automation/approvals/{pending['id']}/decide",
        headers=tariq,
        json={"decision": "approved", "notes": "Verified by CEO"},
    )
    assert dec.status_code == 200 and dec.json()["status"] == "approved"

    # Inbound signed n8n webhook verification
    payload = {"event": "invoice_overdue", "invoice": "INV-001"}
    bad_wh = await client.post(
        "/api/v1/automation/webhooks/n8n/WF-INV-REMINDER",
        headers={"X-N8N-Signature": "invalid"},
        json=payload,
    )
    assert bad_wh.status_code == 401

    secret = get_settings().N8N_WEBHOOK_SECRET
    sig = hmac.new(secret.encode(), json.dumps(payload, sort_keys=True).encode(), hashlib.sha256).hexdigest()
    good_wh = await client.post(
        "/api/v1/automation/webhooks/n8n/WF-INV-REMINDER",
        headers={"X-N8N-Signature": sig},
        json=payload,
    )
    assert good_wh.status_code == 200 and good_wh.json()["status"] == "accepted"
