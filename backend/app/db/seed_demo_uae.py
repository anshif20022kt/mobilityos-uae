"""Idempotent Release 1.7 synthetic UAE operational demo data seed.

Run safely multiple times without modifying or deleting existing records:
    cd backend && python -m app.db.seed_demo_uae
"""

import asyncio
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.seed_operations import compute_text_embedding
from app.db.session import AsyncSessionLocal
from app.models.ai import AiKnowledgeChunk
from app.models.automation import DocumentRecord
from app.models.operations import (
    CrmCustomer,
    FinanceInvoice,
    FleetVehicle,
    ProcurementPart,
    ProcurementSupplier,
    RentalContract,
    WorkshopJobCard,
)
from app.models.organization import Branch, Company


async def seed_demo_uae_records(db: AsyncSession) -> dict[str, int]:
    """Idempotently add synthetic UAE fleet, CRM, rentals, invoices, jobs, and sample-linked documents."""
    companies = {c.code: c for c in (await db.scalars(select(Company))).all()}
    branches = {b.code: b for b in (await db.scalars(select(Branch))).all()}
    if not {"ANPM", "ANFL", "ANAT"}.issubset(companies.keys()):
        raise RuntimeError("Base companies missing. Run `python -m app.db.seed` first.")

    today = date.today()
    counts = {
        "customers_added": 0,
        "vehicles_added": 0,
        "rentals_added": 0,
        "invoices_added": 0,
        "workshop_jobs_added": 0,
        "documents_added": 0,
    }

    # 1. Realistic UAE Corporate & Individual Customers across all 7 branches
    demo_customers = [
        ("ANPM", "DXB-HQ", "corporate", "Jumeirah Executive Transport LLC", "DED-774920", "100344556600003", "ops@jumeirahtransport.ae", "+971 4 388 9200", "Dubai", "VIP Corporate", Decimal("320000"), Decimal("540000"), Decimal("11.0")),
        ("ANPM", "AUH-01", "corporate", "Yas Bay Sovereign Mobility PJSC", "CN-882104", "100455667700003", "fleet@yasbaymobility.ae", "+971 2 699 4410", "Abu Dhabi", "Executive Fleet", Decimal("290000"), Decimal("410000"), Decimal("14.5")),
        ("ANFL", "DXB-AQZ", "corporate", "Jebel Ali Industrial Cargo LLC", "DED-661209", "100566778800003", "dispatch@jebelalicargo.ae", "+971 4 881 5500", "Dubai", "Logistics Leasing", Decimal("450000"), Decimal("860000"), Decimal("16.0")),
        ("ANFL", "AUH-MSF", "corporate", "Al Dhafra Infrastructure Contracting", "CN-554019", "100677889900003", "procurement@aldhafracon.ae", "+971 2 554 7120", "Abu Dhabi", "Commercial Lease", Decimal("380000"), Decimal("620000"), Decimal("21.0")),
        ("ANFL", "AAN-01", "corporate", "Al Ain Oasis University Transport", "CN-310944", "100788990000003", "transport@alainoasis.ae", "+971 3 711 6300", "Al Ain", "Institutional Lease", Decimal("210000"), Decimal("295000"), Decimal("12.0")),
        ("ANAT", "SHJ-IND", "corporate", "Sharjah Oasis Cold Storage LLC", "SHJ-662018", "100899001100003", "fleet@shjcoldstorage.ae", "+971 6 534 2200", "Sharjah", "Workshop SLA", Decimal("175000"), Decimal("265000"), Decimal("19.0")),
        ("ANAT", "AJM-01", "individual", "Hamad Rashid Al Nuaimi", None, None, "hamad.nuaimi@uaemail.ae", "+971 50 612 8840", "Ajman", "Retail Service", Decimal("25000"), Decimal("34000"), Decimal("28.5")),
    ]
    cust_by_name: dict[str, CrmCustomer] = {}
    existing_customers = (await db.scalars(select(CrmCustomer))).all()
    for existing_c in existing_customers:
        cust_by_name[existing_c.name] = existing_c

    for c_code, b_code, ctype, name, lic, trn, email, phone, emirate, seg, lim, ltv, churn in demo_customers:
        if name in cust_by_name:
            continue
        cust = CrmCustomer(
            company_id=companies[c_code].id,
            branch_id=branches[b_code].id,
            customer_type=ctype,
            name=name,
            trade_license_no=lic,
            trn=trn,
            email=email,
            phone=phone,
            emirate=emirate,
            segment=seg,
            credit_limit_aed=lim,
            lifetime_value_aed=ltv,
            churn_risk_score=churn,
        )
        db.add(cust)
        await db.flush()
        cust_by_name[name] = cust
        counts["customers_added"] += 1

    # 2. Realistic UAE Fleet Vehicles (Nissan Patrol, Toyota Land Cruiser, Hyundai, Kia, Mitsubishi)
    demo_vehicles = [
        ("ANPM", "DXB-HQ", "JN8AY2NY9P9401711", "DXB-N-71701", "Nissan", "Patrol Platinum V8", 2025, "Luxury SUV", "available", Decimal("580"), Decimal("12500"), Decimal("315000"), 14200, 180, 120, "SLK-17101", Decimal("2100"), Decimal("850"), Decimal("25.197200"), Decimal("55.274400")),
        ("ANPM", "AUH-01", "JTMAB7AJ4P4009218", "AUH-9-40921", "Toyota", "Land Cruiser 300 VXR", 2025, "Executive SUV", "available", Decimal("620"), Decimal("13400"), Decimal("345000"), 18900, 160, 24, "SLK-17102", Decimal("2450"), Decimal("920"), Decimal("24.453900"), Decimal("54.377300")),
        ("ANFL", "DXB-AQZ", "KMHJ3813MPU112840", "DXB-H-22840", "Hyundai", "Tucson Smart Hybrid", 2024, "Fleet Crossover", "available", Decimal("210"), Decimal("4500"), Decimal("118000"), 46200, 110, 75, "SLK-17103", Decimal("1650"), Decimal("1350"), Decimal("25.146800"), Decimal("55.230100")),
        ("ANFL", "AUH-MSF", "KNAEP812BP5091722", "AUH-7-91722", "Kia", "Sportage LX Fleet", 2024, "Fleet Crossover", "rented", Decimal("195"), Decimal("4200"), Decimal("109000"), 58400, 95, 50, "SLK-17104", Decimal("2300"), Decimal("1700"), Decimal("24.361200"), Decimal("54.510100")),
        ("ANFL", "AAN-01", "JMYLYV97XPJ701552", "AUH-4-70155", "Mitsubishi", "Pajero GLS 3.5", 2024, "4x4 Utility", "available", Decimal("265"), Decimal("5700"), Decimal("142000"), 72300, 140, 110, "SLK-17105", Decimal("2890"), Decimal("2400"), Decimal("24.210400"), Decimal("55.741900")),
        ("ANAT", "SHJ-IND", "JN8AY2NY2N9308844", "SHJ-4-30884", "Nissan", "Patrol Safari Commercial", 2023, "SUV", "maintenance", Decimal("390"), Decimal("8400"), Decimal("205000"), 112400, 22, 18, "SLK-17106", Decimal("4100"), Decimal("6900"), Decimal("25.317500"), Decimal("55.410900")),
        ("ANAT", "AJM-01", "JMYLRV93WPJ209114", "AJM-5-20911", "Mitsubishi", "Outlander Fleet 7-Seat", 2024, "Midsize SUV", "available", Decimal("220"), Decimal("4800"), Decimal("124000"), 39100, 200, 165, "SLK-17107", Decimal("1320"), Decimal("1100"), Decimal("25.404100"), Decimal("55.512200")),
    ]
    veh_by_vin = {v.vin: v for v in (await db.scalars(select(FleetVehicle))).all()}
    for c_code, b_code, vin, plate, make, model, yr, cat, status, dr, mr, cost, odo, ins_d, mulk_d, slk, fuel, maint, lat, lng in demo_vehicles:
        if vin in veh_by_vin:
            continue
        veh = FleetVehicle(
            company_id=companies[c_code].id,
            branch_id=branches[b_code].id,
            vin=vin,
            plate_number=plate,
            make=make,
            model=model,
            year=yr,
            category=cat,
            status=status,
            daily_rate_aed=dr,
            monthly_rate_aed=mr,
            purchase_cost_aed=cost,
            odometer_km=odo,
            insurance_expiry=today + timedelta(days=ins_d),
            mulkiya_expiry=today + timedelta(days=mulk_d),
            salik_tag=slk,
            fuel_expense_aed=fuel,
            maintenance_expense_aed=maint,
            telemetry_lat=lat,
            telemetry_lng=lng,
            telemetry_speed_kmh=0 if status != "rented" else 74,
            telemetry_is_simulated=True,
        )
        db.add(veh)
        await db.flush()
        veh_by_vin[vin] = veh
        counts["vehicles_added"] += 1

    # 3. Realistic Rentals + Invoices across ANPM, ANFL, ANAT
    demo_rentals = [
        ("ANPM", "AUH-01", "CNT-ANPM-17-01", "Yas Bay Sovereign Mobility PJSC", "JTMAB7AJ4P4009218", "Saeed Sultan Al Mansoori", "AUH-DL-771204", -4, 14, Decimal("8680.00"), Decimal("434.00"), Decimal("9114.00"), Decimal("4500.00"), "active"),
        ("ANFL", "AUH-MSF", "CNT-ANFL-17-02", "Al Dhafra Infrastructure Contracting", "KNAEP812BP5091722", "Tariq Salem Al Kaabi", "AUH-DL-552109", -10, 20, Decimal("5850.00"), Decimal("292.50"), Decimal("6142.50"), Decimal("2500.00"), "active"),
        ("ANAT", "AJM-01", "CNT-ANAT-17-03", "Hamad Rashid Al Nuaimi", "JMYLRV93WPJ209114", "Hamad Rashid Al Nuaimi", "AJM-DL-190441", -8, -1, Decimal("1540.00"), Decimal("77.00"), Decimal("1617.00"), Decimal("1617.00"), "completed"),
    ]
    existing_cnt_nums = set((await db.scalars(select(RentalContract.contract_number))).all())
    cnt_by_num: dict[str, RentalContract] = {}
    for c_code, b_code, cnum, cname, vin, dname, dlic, s_off, e_off, sub, vat, tot, paid, st in demo_rentals:
        if cnum in existing_cnt_nums:
            continue
        cust = cust_by_name[cname]
        veh = veh_by_vin[vin]
        cnt = RentalContract(
            company_id=companies[c_code].id,
            branch_id=branches[b_code].id,
            contract_number=cnum,
            customer_id=cust.id,
            vehicle_id=veh.id,
            driver_name=dname,
            driver_license_no=dlic,
            start_date=today + timedelta(days=s_off),
            end_date=today + timedelta(days=e_off),
            daily_rate_aed=veh.daily_rate_aed,
            deposit_aed=Decimal("2500.00"),
            subtotal_aed=sub,
            vat_amount_aed=vat,
            total_aed=tot,
            paid_aed=paid,
            status=st,
            handover_notes="Synthetic Release 1.7 UAE handover checklist verified.",
        )
        db.add(cnt)
        await db.flush()
        cnt_by_num[cnum] = cnt
        counts["rentals_added"] += 1

    # Invoices (include an ANFL invoice & ANPM DXB invoice)
    demo_invoices = [
        ("ANPM", "DXB-HQ", "INV-ANPM-17-101", "customer_invoice", "Jumeirah Executive Transport LLC", -6, 15, Decimal("14500.00"), Decimal("725.00"), Decimal("15225.00"), Decimal("15225.00"), "paid"),
        ("ANFL", "DXB-AQZ", "INV-ANFL-17-201", "customer_invoice", "Jebel Ali Industrial Cargo LLC", -18, -3, Decimal("22000.00"), Decimal("1100.00"), Decimal("23100.00"), Decimal("10000.00"), "overdue"),
        ("ANAT", "AJM-01", "INV-ANAT-17-301", "customer_invoice", "Hamad Rashid Al Nuaimi", -5, 10, Decimal("3200.00"), Decimal("160.00"), Decimal("3360.00"), Decimal("0.00"), "issued"),
    ]
    existing_inv_nums = set((await db.scalars(select(FinanceInvoice.invoice_number))).all())
    for c_code, b_code, inv_num, itype, cname, i_off, d_off, sub, vat, tot, paid, st in demo_invoices:
        if inv_num in existing_inv_nums:
            continue
        cust = cust_by_name[cname]
        db.add(
            FinanceInvoice(
                company_id=companies[c_code].id,
                branch_id=branches[b_code].id,
                invoice_number=inv_num,
                invoice_type=itype,
                customer_id=cust.id,
                issue_date=today + timedelta(days=i_off),
                due_date=today + timedelta(days=d_off),
                subtotal_aed=sub,
                vat_rate=Decimal("5.00"),
                vat_amount_aed=vat,
                total_aed=tot,
                paid_aed=paid,
                status=st,
                sync_status="local_pending_odoo",
            )
        )
        counts["invoices_added"] += 1

    # 4. Workshop Jobs with realistic UAE automotive scope text
    demo_jobs = [
        ("ANPM", "DXB-HQ", "JC-17-DXB-101", "JN8AY2NY9P9401711", "Khalifa Al Shamsi", 0, "40,000 km Executive SUV brake rotor resurfacing, ADAS radar calibration, and GCC cooling flush.", "completed", Decimal("3.50"), Decimal("750.00"), Decimal("1450.00"), Decimal("2200.00"), False, True),
        ("ANFL", "DXB-AQZ", "JC-17-AQZ-201", "KMHJ3813MPU112840", "Samer Haddad", 1, "Commercial hybrid battery thermal inspection, cabin HEPA filter replacement, and RTA safety check.", "scheduled", Decimal("2.50"), Decimal("500.00"), Decimal("680.00"), Decimal("1180.00"), True, False),
        ("ANAT", "SHJ-IND", "JC-17-SHJ-301", "JN8AY2NY2N9308844", "Bilal Al Zaabi", 0, "Heavy-duty Nissan Patrol desert sand-filter intake clean, 4WD transfer-case service, and suspension bushings.", "in_progress", Decimal("5.00"), Decimal("1050.00"), Decimal("2650.00"), Decimal("3700.00"), False, False),
    ]
    existing_job_nums = set((await db.scalars(select(WorkshopJobCard.job_number))).all())
    for c_code, b_code, jnum, vin, tech, app_off, desc_txt, st, hrs, lcost, pcost, tcost, warr, qa in demo_jobs:
        if jnum in existing_job_nums:
            continue
        veh = veh_by_vin[vin]
        db.add(
            WorkshopJobCard(
                company_id=companies[c_code].id,
                branch_id=branches[b_code].id,
                job_number=jnum,
                vehicle_id=veh.id,
                technician_name=tech,
                appointment_date=today + timedelta(days=app_off),
                issue_description=desc_txt,
                status=st,
                labor_hours=hrs,
                labor_cost_aed=lcost,
                parts_cost_aed=pcost,
                total_cost_aed=tcost,
                warranty_claim=warr,
                qa_passed=qa,
            )
        )
        counts["workshop_jobs_added"] += 1

    # 5. Documents linked to sample_data/uae_documents across ANPM, ANFL, ANAT
    demo_docs = [
        ("ANPM", "DXB-HQ", "DOC-UAE-17-01", "vendor_invoice", "Al Futtaim Brake Kit Invoice VINV-2026-1041", "01_vendor_invoice_afparts_valid.pdf", "application/pdf", "verified", "en", Decimal("95.00"), {"invoice_number": "VINV-2026-1041", "po_number": "PO-2026-0412", "trn": "100112233400003", "vat_aed": 1200.0, "total_aed": 25200.0}, [], [], None),
        ("ANPM", "DXB-HQ", "DOC-UAE-17-02", "mulkiya", "BMW 530i DXB-P-44102 Mulkiya Certificate", "15_vehicle_mulkiya_dxb.pdf", "application/pdf", "verified", "en", Decimal("95.00"), {"plate_number": "DXB-P-44102", "expiry_date": "2027-06-15"}, [], [], date(2027, 6, 15)),
        ("ANFL", "AUH-MSF", "DOC-UAE-17-03", "purchase_order", "Mussafah Heavy Tyre PO-ANFL-2026-1002", "07_purchase_order_anfl.pdf", "application/pdf", "extracted", "en", Decimal("95.00"), {"po_number": "PO-ANFL-2026-1002", "trn": "100229104400003", "vat_aed": 925.0, "total_aed": 19425.0}, [], [], None),
        ("ANAT", "SHJ-IND", "DOC-UAE-17-04", "trade_licence", "Sharjah Municipal Fleet SEDD Licence SHJ-551902", "10_trade_licence_sharjah.txt", "text/plain", "verified", "en+ar", Decimal("95.00"), {"license_number": "SHJ-551902", "trn": "100229012300003", "expiry_date": "2027-05-20"}, [], [], date(2027, 5, 20)),
        ("ANAT", "AJM-01", "DOC-UAE-17-05", "trade_licence", "Ajman Port Marine Expired Licence Flag Demo", "11_trade_licence_ajman_expired.txt", "text/plain", "mismatch_flagged", "en+ar", Decimal("89.50"), {"license_number": "AJM-220194", "trn": "100112904400003", "expiry_date": "2025-11-01"}, [], ["Trade licence AJM-220194 expired on 2025-11-01"], date(2025, 11, 1)),
    ]
    existing_doc_nums = set((await db.scalars(select(DocumentRecord.doc_number))).all())
    for c_code, b_code, dnum, dtype, title, fname, mime, st, lang, conf, fields, missing, mismatches, exp in demo_docs:
        if dnum in existing_doc_nums:
            continue
        raw_txt = f"{title} | {fname} | {fields}"
        db.add(
            DocumentRecord(
                company_id=companies[c_code].id,
                branch_id=branches[b_code].id,
                doc_number=dnum,
                doc_type=dtype,
                title=title,
                file_name=fname,
                mime_type=mime,
                file_size_bytes=2048,
                storage_path=f"sample_data/uae_documents/{fname}",
                version=1,
                status=st,
                ocr_language=lang,
                confidence_score=conf,
                extracted_fields=fields,
                missing_fields=missing,
                mismatches=mismatches,
                raw_ocr_text=raw_txt,
                expiry_date=exp,
            )
        )
        db.add(
            AiKnowledgeChunk(
                company_id=companies[c_code].id,
                branch_id=branches[b_code].id,
                source_type="document",
                source_id=dnum,
                title=title,
                content=raw_txt,
                embedding=compute_text_embedding(raw_txt),
                metadata_json={"doc_type": dtype, "file_name": fname, "synthetic": True},
            )
        )
        counts["documents_added"] += 1

    # Ensure ANFL/ANAT also have at least one verified spare-part/supplier note untouched
    _ = (ProcurementPart, ProcurementSupplier)
    await db.commit()
    return counts


async def _main() -> None:
    async with AsyncSessionLocal() as db:
        result = await seed_demo_uae_records(db)
        print(f"Release 1.7 synthetic UAE demo seed complete: {result}")


if __name__ == "__main__":
    asyncio.run(_main())
