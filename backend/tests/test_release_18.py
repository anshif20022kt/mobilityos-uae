from datetime import UTC, datetime, timedelta
from io import BytesIO
from types import SimpleNamespace

import pytest
from httpx import AsyncClient
from PIL import Image
from pypdf import PdfReader

from app.core.rate_limit import rate_limiter
from tests.conftest import login_and_get_headers


def _make_png_bytes() -> bytes:
    buf = BytesIO()
    Image.new("RGB", (120, 40), color=(255, 255, 255)).save(buf, format="PNG")
    return buf.getvalue()


@pytest.mark.asyncio
async def test_release_18_rate_limit_header_gated_by_app_env(client: AsyncClient, monkeypatch: pytest.MonkeyPatch):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")

    # In development/test, X-Test-RateLimit is honored
    rate_limiter.reset()
    dev_headers = {**tariq, "X-RateLimit-Scope": "r18-dev", "X-Test-RateLimit": "2"}
    assert (await client.get("/api/v1/companies", headers=dev_headers)).status_code == 200
    assert (await client.get("/api/v1/companies", headers=dev_headers)).status_code == 200
    blocked = await client.get("/api/v1/companies", headers=dev_headers)
    assert blocked.status_code == 429

    # In production, X-Test-RateLimit is ignored completely
    rate_limiter.reset()
    monkeypatch.setattr(
        "app.core.rate_limit.get_settings",
        lambda: SimpleNamespace(APP_ENV="production"),
    )
    prod_headers = {**tariq, "X-RateLimit-Scope": "r18-prod", "X-Test-RateLimit": "1"}
    r1 = await client.get("/api/v1/companies", headers=prod_headers)
    r2 = await client.get("/api/v1/companies", headers=prod_headers)
    assert r1.status_code == 200 and r2.status_code == 200
    assert r2.headers.get("X-RateLimit-Limit") == "240"
    rate_limiter.reset()


@pytest.mark.asyncio
async def test_release_18_tesseract_ara_eng_ocr_and_fallback(client: AsyncClient, monkeypatch: pytest.MonkeyPatch):
    khalid = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")
    png_bytes = _make_png_bytes()

    # 1. Mock tesseract available returning bilingual Arabic+English invoice text
    monkeypatch.setattr(
        "app.modules.automation.ocr_engine.shutil.which",
        lambda cmd: "/usr/bin/tesseract" if cmd == "tesseract" else None,
    )

    def fake_run(cmd, **_kwargs):
        assert "ara+eng" in cmd
        return SimpleNamespace(
            returncode=0,
            stdout="فاتورة ضريبية Al Noor Auto Parts\nINV-2026-991 TRN 100234567890003 VAT 5% AED 250.00 Total AED 5250.00",
        )

    monkeypatch.setattr("app.modules.automation.ocr_engine.subprocess.run", fake_run)

    up_tess = await client.post(
        "/api/v1/documents/upload",
        headers=khalid,
        data={"doc_type": "vendor_invoice", "title": "Scanned Bilingual Invoice"},
        files={"file": ("scan.png", BytesIO(png_bytes), "image/png")},
    )
    assert up_tess.status_code == 201, up_tess.text
    body_tess = up_tess.json()
    assert body_tess["ocr_language"] == "en+ar"
    assert body_tess["extracted_fields"]["ocr_engine"] == "tesseract_ara_eng"
    assert body_tess["extracted_fields"]["trn"] == "100234567890003"
    assert body_tess["extracted_fields"]["total_aed"] == 5250.0

    # 2. When tesseract binary is absent, cleanly fall back to pasted ocr_text_hint
    monkeypatch.setattr("app.modules.automation.ocr_engine.shutil.which", lambda _cmd: None)
    up_fb = await client.post(
        "/api/v1/documents/upload",
        headers=khalid,
        data={
            "doc_type": "mulkiya",
            "title": "Fallback Mulkiya",
            "ocr_text_hint": "Plate DXB-A-48210 Expiry: 2028-09-01",
        },
        files={"file": ("mulkiya.png", BytesIO(png_bytes), "image/png")},
    )
    assert up_fb.status_code == 201, up_fb.text
    body_fb = up_fb.json()
    assert body_fb["extracted_fields"]["ocr_engine"] == "pasted_text_fallback"
    assert body_fb["extracted_fields"]["plate_number"] == "DXB-A-48210"


@pytest.mark.asyncio
async def test_release_18_pdf_exports_and_branch_isolation(client: AsyncClient):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    khalid = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")
    reem = await login_and_get_headers(client, "reem.almansoori@alnoor.ae", "Sharjah123!")

    branches = (await client.get("/api/v1/branches", headers=tariq)).json()
    auh_branch_id = next(b["id"] for b in branches if b["code"] == "AUH-01")
    tariq_auh = {**tariq, "X-Branch-Id": auh_branch_id}

    # 1. Invoice PDF export & branch isolation
    dxb_invoices = (await client.get("/api/v1/finance/invoices", headers=khalid)).json()
    assert len(dxb_invoices) >= 1
    dxb_inv = dxb_invoices[0]

    pdf_inv = await client.get(f"/api/v1/finance/invoices/{dxb_inv['id']}/pdf", headers=khalid)
    assert pdf_inv.status_code == 200
    assert pdf_inv.headers["content-type"] == "application/pdf"
    parsed_inv = PdfReader(BytesIO(pdf_inv.content))
    assert dxb_inv["invoice_number"] in (parsed_inv.pages[0].extract_text() or "")

    # AUH-01 invoice cannot be exported by DXB-HQ manager Khalid
    auh_invoices = (await client.get("/api/v1/finance/invoices", headers=tariq_auh)).json()
    auh_only_invs = [i for i in auh_invoices if i["id"] not in {x["id"] for x in dxb_invoices}]
    if auh_only_invs:
        denied_inv = await client.get(f"/api/v1/finance/invoices/{auh_only_invs[0]['id']}/pdf", headers=khalid)
        assert denied_inv.status_code == 404

    # 2. Rental Agreement PDF export
    dxb_contracts = (await client.get("/api/v1/rentals/contracts", headers=khalid)).json()
    assert len(dxb_contracts) >= 1
    c = dxb_contracts[0]
    pdf_cnt = await client.get(f"/api/v1/rentals/contracts/{c['id']}/pdf", headers=khalid)
    assert pdf_cnt.status_code == 200
    parsed_cnt = PdfReader(BytesIO(pdf_cnt.content))
    assert c["contract_number"] in (parsed_cnt.pages[0].extract_text() or "")
    # Reem (ANAT) blocked from ANPM rental contract PDF via tenant isolation
    assert (await client.get(f"/api/v1/rentals/contracts/{c['id']}/pdf", headers=reem)).status_code in (403, 404)

    # 3. WPS Payroll PDF export & branch confidentiality
    prep = await client.post("/api/v1/hr/payroll-runs/prepare", headers=tariq_auh, json={"period_month": "2028-11"})
    assert prep.status_code in (200, 201)
    auh_run_id = prep.json()["id"]
    pdf_wps = await client.get(f"/api/v1/hr/payroll-runs/{auh_run_id}/pdf", headers=tariq_auh)
    assert pdf_wps.status_code == 200
    parsed_wps = PdfReader(BytesIO(pdf_wps.content))
    assert "2028-11" in (parsed_wps.pages[0].extract_text() or "")
    # Khalid (DXB-HQ) must NOT export AUH-01 payroll run PDF
    assert (await client.get(f"/api/v1/hr/payroll-runs/{auh_run_id}/pdf", headers=khalid)).status_code == 404


@pytest.mark.asyncio
async def test_release_18_audit_trail_filters_user_module_and_dates(client: AsyncClient):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")

    utc_today = datetime.now(UTC).date()
    today_str = utc_today.isoformat()
    tomorrow_str = (utc_today + timedelta(days=1)).isoformat()

    filtered = await client.get(
        f"/api/v1/audit-logs?actor_email=tariq.almaktoum&module=auth&status=success&date_from={today_str}&date_to={today_str}",
        headers=tariq,
    )
    assert filtered.status_code == 200, filtered.text
    body = filtered.json()
    assert body["total"] >= 1
    assert all("tariq.almaktoum" in (item["actor_email"] or "") for item in body["items"])

    future_empty = await client.get(f"/api/v1/audit-logs?date_from={tomorrow_str}", headers=tariq)
    assert future_empty.status_code == 200
    assert future_empty.json()["total"] == 0
