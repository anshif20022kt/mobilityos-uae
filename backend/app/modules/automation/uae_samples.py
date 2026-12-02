"""Curated catalog and safe file loader for synthetic UAE sample documents."""

from pathlib import Path

UAE_SAMPLE_CATALOG: list[dict[str, str]] = [
    {
        "filename": "01_vendor_invoice_afparts_valid.pdf",
        "doc_type": "vendor_invoice",
        "title": "Al Futtaim Genuine Spare Parts — Tax Invoice VINV-2026-1041",
        "description": "Valid PDF vendor invoice with 15-digit UAE TRN and 5% VAT matching PO-2026-0412.",
        "ocr_text_hint": "TAX INVOICE VINV-2026-1041 PO-2026-0412 TRN 100112233400003 VAT AED 1200.00 TOTAL AED 25200.00",
    },
    {
        "filename": "02_vendor_invoice_shj_valid.txt",
        "doc_type": "vendor_invoice",
        "title": "Sharjah Diagnostics Bilingual Tax Invoice VINV-SHJ-2026-209",
        "description": "Arabic/English TXT invoice matching PO-2026-0415 with 5% VAT.",
        "ocr_text_hint": "فاتورة ضريبية VINV-SHJ-2026-209 PO-2026-0415 TRN 100441092100003 VAT AED 800.00 TOTAL AED 16800.00",
    },
    {
        "filename": "04_vendor_invoice_mismatch_total.txt",
        "doc_type": "vendor_invoice",
        "title": "Vendor Invoice VINV-2026-9914 (Overcharge Mismatch Demo)",
        "description": "Deliberate AED 2,100 overcharge against PO-2026-0412 to test mismatch flagging.",
        "ocr_text_hint": "VINV-2026-9914 PO-2026-0412 TRN 100112233400003 VAT AED 1300.00 TOTAL AED 27300.00",
    },
    {
        "filename": "05_vendor_invoice_missing_trn.txt",
        "doc_type": "vendor_invoice",
        "title": "Vendor Invoice VINV-ERR-005 (Missing TRN & VAT Demo)",
        "description": "Deliberate incomplete tax invoice missing VAT & TRN fields.",
        "ocr_text_hint": "VINV-ERR-005 TOTAL AED 4200.00",
    },
    {
        "filename": "06_purchase_order_anpm.txt",
        "doc_type": "purchase_order",
        "title": "ANPM Purchase Order PO-ANPM-2026-1001",
        "description": "Bilingual Arabic/English purchase order for DXB-HQ brake & oil stock.",
        "ocr_text_hint": "أمر شراء PO-ANPM-2026-1001 TRN 100112233400003 TOTAL AED 14700.00",
    },
    {
        "filename": "09_trade_licence_ded_dubai.pdf",
        "doc_type": "trade_licence",
        "title": "Emirates Horizon Logistics — Dubai DED Trade Licence",
        "description": "Valid Dubai DET commercial trade licence with 15-digit TRN and 2027 expiry.",
        "ocr_text_hint": "DED-908112 TRN 100311220400003 EXPIRY: 2027-08-15",
    },
    {
        "filename": "11_trade_licence_ajman_expired.txt",
        "doc_type": "trade_licence",
        "title": "Ajman Port Marine — Expired DED Licence Demo",
        "description": "Deliberate expired licence (2025-11-01) triggering expiry mismatch alert.",
        "ocr_text_hint": "دائرة التنمية الاقتصادية عجمان AJM-220194 TRN 100112904400003 EXPIRY: 2025-11-01",
    },
    {
        "filename": "12_emirates_id_emirati_valid.txt",
        "doc_type": "emirates_id",
        "title": "Khalifa Al Suwaidi — UAE Emirates ID Card",
        "description": "Bilingual synthetic Emirates ID (784-1988-4512098-1) valid until 2028.",
        "ocr_text_hint": "الهيئة الاتحادية للهوية 784-1988-4512098-1 UAE-EMP-101 EXPIRY: 2028-04-30",
    },
    {
        "filename": "15_vehicle_mulkiya_dxb.pdf",
        "doc_type": "mulkiya",
        "title": "BMW 530i DXB-P-44102 — Dubai RTA Mulkiya",
        "description": "Synthetic Dubai RTA Mulkiya registration certificate.",
        "ocr_text_hint": "Plate DXB-P-44102 EXPIRY: 2027-06-15",
    },
    {
        "filename": "18_rental_agreement_corporate.pdf",
        "doc_type": "rental_agreement",
        "title": "Corporate Rental Agreement CNT-ANPM-2026-8801",
        "description": "Synthetic corporate fleet rental agreement with 5% VAT schedule.",
        "ocr_text_hint": "CNT-ANPM-2026-8801 DXB-L-81209 TRN 100311220400003 TOTAL AED 19950.00",
    },
]

_SAMPLES_BY_NAME = {item["filename"]: item for item in UAE_SAMPLE_CATALOG}


def resolve_sample_dir() -> Path | None:
    """Locate sample_data/uae_documents cleanly when present in repository layout."""
    for parent in Path(__file__).resolve().parents:
        candidate = parent / "sample_data" / "uae_documents"
        if candidate.is_dir():
            return candidate
    return None


def list_sample_documents() -> list[dict[str, str]]:
    sample_dir = resolve_sample_dir()
    if sample_dir is None:
        return UAE_SAMPLE_CATALOG

    # Include curated metadata plus any extra files on disk in sample_data/uae_documents
    items: list[dict[str, str]] = []
    seen: set[str] = set()
    for meta in UAE_SAMPLE_CATALOG:
        if (sample_dir / meta["filename"]).is_file():
            items.append(meta)
            seen.add(meta["filename"])
    for path in sorted(sample_dir.iterdir()):
        if path.is_file() and path.name not in seen and path.suffix.lower() in {".txt", ".pdf"}:
            items.append(
                {
                    "filename": path.name,
                    "doc_type": "vendor_invoice" if "invoice" in path.name else "trade_licence",
                    "title": path.stem.replace("_", " ").title(),
                    "description": f"Synthetic UAE sample fixture ({path.name})",
                    "ocr_text_hint": "",
                }
            )
    return items


def read_sample_document_bytes(filename: str) -> tuple[bytes, str] | None:
    safe_name = Path(filename).name
    if safe_name != filename:
        return None
    sample_dir = resolve_sample_dir()
    if sample_dir is not None:
        base_resolved = sample_dir.resolve()
        target = (base_resolved / safe_name).resolve()
        if target.parent == base_resolved and target.is_file():
            mime = "application/pdf" if target.suffix.lower() == ".pdf" else "text/plain"
            return target.read_bytes(), mime

    meta = _SAMPLES_BY_NAME.get(safe_name)
    if meta is not None:
        text = f"{meta['title']}\n{meta['ocr_text_hint']}\n".encode()
        return text, "text/plain"
    return None
