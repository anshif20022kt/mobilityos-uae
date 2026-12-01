import hashlib
import math
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ai import AiKnowledgeChunk, ExternalConnector, IntegrationSyncLog
from app.models.automation import (
    ApprovalRequest,
    AutomationExecution,
    AutomationWorkflow,
    DocumentRecord,
)
from app.models.hr import HrAttendanceLog, HrEmployee, HrLeaveRequest, HrPayrollRun
from app.models.operations import (
    CrmCustomer,
    CrmInteraction,
    CrmOpportunity,
    FinanceInvoice,
    FinancePayment,
    FleetIncident,
    FleetVehicle,
    ProcurementPart,
    ProcurementPurchaseOrder,
    ProcurementSupplier,
    RentalContract,
    WorkshopJobCard,
)
from app.models.organization import Branch, Company, Department


def compute_text_embedding(text: str, dims: int = 32) -> list[float]:
    """Deterministic lightweight semantic hashing embedding for portable pgvector/NumPy RAG."""
    vec = [0.0] * dims
    tokens = [t.strip(".,:;!?()[]{}").lower() for t in text.split() if len(t) > 2]
    if not tokens:
        return vec
    for tok in tokens:
        digest = hashlib.sha256(tok.encode("utf-8")).digest()
        idx = int.from_bytes(digest[:2], "big") % dims
        sign = 1.0 if digest[2] % 2 == 0 else -1.0
        vec[idx] += sign
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 6) for v in vec]


async def seed_enterprise_operations(
    db: AsyncSession,
    company_map: dict[str, Company],
    branch_map: dict[str, Branch],
    dept_map: dict[tuple[str, str], Department],
) -> None:
    """Idempotently populate connected Release 1.2–1.5 UAE operational records."""
    existing_vehicle = await db.scalar(select(FleetVehicle).limit(1))
    if existing_vehicle is not None:
        return

    today = date.today()

    # 1. CRM Customers (Across all 3 companies and 5 Emirates)
    customers_spec = [
        ("ANPM", "DXB-HQ", "corporate", "Emirates Horizon Logistics LLC", "CN-908112", "100311220400003", "fleet@emirateshorizon.ae", "+971 4 399 4100", "Dubai", "Enterprise Fleet", Decimal("250000"), Decimal("482000"), Decimal("12.5")),
        ("ANPM", "AUH-01", "corporate", "Corniche Sovereign Hospitality Group", "CN-774310", "100441209800003", "transport@cornichehospitality.ae", "+971 2 622 8900", "Abu Dhabi", "VIP Hospitality", Decimal("180000"), Decimal("315000"), Decimal("18.0")),
        ("ANPM", "DXB-HQ", "individual", "Rashid Saeed Al Qasimi", None, None, "rashid.alqasimi@uaemail.ae", "+971 50 778 2210", "Dubai", "Executive Monthly", Decimal("35000"), Decimal("42500"), Decimal("24.0")),
        ("ANFL", "DXB-AQZ", "corporate", "Al Quoz Cold Chain Distribution LLC", "CN-552819", "100662301100003", "ops@alquozcoldchain.ae", "+971 4 340 7711", "Dubai", "Commercial Logistics", Decimal("400000"), Decimal("790000"), Decimal("9.5")),
        ("ANFL", "AUH-MSF", "corporate", "Mussafah Energy Field Services PJSC", "CN-441092", "100881234000003", "procurement@mussafahenergy.ae", "+971 2 550 9200", "Abu Dhabi", "Government & Energy", Decimal("550000"), Decimal("1120000"), Decimal("7.0")),
        ("ANFL", "AAN-01", "corporate", "Al Ain Oasis AgriTech Co.", "CN-339104", "100991230400003", "admin@alainagritech.ae", "+971 3 765 2100", "Al Ain", "Regional Fleet", Decimal("120000"), Decimal("186000"), Decimal("31.0")),
        ("ANAT", "SHJ-IND", "corporate", "Sharjah Municipal Fleet Contractors", "SHJ-551902", "100229012300003", "service@sharjahcontractors.ae", "+971 6 544 1900", "Sharjah", "Workshop Contract", Decimal("150000"), Decimal("240000"), Decimal("15.5")),
        ("ANAT", "AJM-01", "corporate", "Ajman Port Marine Support LLC", "AJM-220194", "100112904400003", "logistics@ajmanmarine.ae", "+971 6 740 8100", "Ajman", "Commercial Maintenance", Decimal("95000"), Decimal("118000"), Decimal("42.0")),
    ]

    cust_map: dict[str, CrmCustomer] = {}
    for c_code, b_code, ctype, name, lic, trn, email, phone, emirate, seg, limit_aed, ltv, churn in customers_spec:
        cust = CrmCustomer(
            company_id=company_map[c_code].id,
            branch_id=branch_map[b_code].id,
            customer_type=ctype,
            name=name,
            trade_license_no=lic,
            trn=trn,
            email=email,
            phone=phone,
            emirate=emirate,
            segment=seg,
            credit_limit_aed=limit_aed,
            lifetime_value_aed=ltv,
            churn_risk_score=churn,
        )
        db.add(cust)
        await db.flush()
        cust_map[name] = cust

    opps_spec = [
        ("ANPM", "DXB-HQ", "Emirates Horizon Logistics LLC", "25-Unit Executive Sedan Annual Lease", "negotiation", Decimal("420000"), 75, "QT-ANPM-2026-014"),
        ("ANPM", "AUH-01", "Corniche Sovereign Hospitality Group", "12-Unit Chauffeur SUV Fleet Renewal", "proposal", Decimal("310000"), 55, "QT-ANPM-2026-019"),
        ("ANFL", "DXB-AQZ", "Al Quoz Cold Chain Distribution LLC", "18 Refrigerated Vans 36-Month Lease", "won", Decimal("960000"), 100, "QT-ANFL-2026-008"),
        ("ANFL", "AUH-MSF", "Mussafah Energy Field Services PJSC", "30 Pickup 4x4 Oilfield Contract", "qualified", Decimal("1250000"), 40, None),
        ("ANAT", "SHJ-IND", "Sharjah Municipal Fleet Contractors", "Annual Preventive Maintenance SLA (40 Units)", "negotiation", Decimal("195000"), 80, "QT-ANAT-2026-005"),
    ]
    for c_code, b_code, cust_name, title, stage, val, prob, qref in opps_spec:
        opp = CrmOpportunity(
            company_id=company_map[c_code].id,
            branch_id=branch_map[b_code].id,
            customer_id=cust_map[cust_name].id,
            title=title,
            stage=stage,
            estimated_value_aed=val,
            probability_pct=prob,
            next_follow_up_at=today + timedelta(days=5),
            quotation_ref=qref,
            notes="UAE corporate tender with 5% VAT schedule and Salik pass-through.",
        )
        db.add(opp)
        await db.flush()
        db.add(
            CrmInteraction(
                company_id=company_map[c_code].id,
                branch_id=branch_map[b_code].id,
                customer_id=cust_map[cust_name].id,
                opportunity_id=opp.id,
                channel="whatsapp",
                summary=f"Sent commercial fleet proposal {qref or 'brief'} via WhatsApp Business adapter.",
            )
        )

    # 2. Fleet Vehicles & Incidents (Simulated GPS coordinates across UAE)
    vehicles_spec = [
        ("ANPM", "DXB-HQ", "WBA53BH09MWX10201", "DXB-P-44102", "BMW", "530i M Sport", 2025, "Executive Sedan", "rented", Decimal("450"), Decimal("9800"), Decimal("245000"), 28400, 145, 28, "SLK-99102", Decimal("1850"), Decimal("1400"), Decimal("25.186500"), Decimal("55.274400"), 64),
        ("ANPM", "DXB-HQ", "JTJHY7AX8N4311809", "DXB-L-81209", "Lexus", "LX 600", 2025, "Luxury SUV", "available", Decimal("950"), Decimal("21000"), Decimal("490000"), 19200, 190, 42, "SLK-99103", Decimal("2200"), Decimal("950"), Decimal("25.077200"), Decimal("55.133100"), 0),
        ("ANPM", "AUH-01", "W1KZF8DB2PA102931", "AUH-12-77412", "Mercedes-Benz", "E300 AMG", 2024, "Executive Sedan", "rented", Decimal("480"), Decimal("10400"), Decimal("265000"), 41200, 19, 16, "SLK-88201", Decimal("2400"), Decimal("2100"), Decimal("24.466700"), Decimal("54.366700"), 82),
        ("ANFL", "DXB-AQZ", "JTEBR3FJ5PK290114", "DXB-C-50114", "Toyota", "Land Cruiser Prado", 2024, "Fleet SUV", "rented", Decimal("340"), Decimal("7400"), Decimal("195000"), 64500, 95, 60, "SLK-77101", Decimal("3100"), Decimal("2900"), Decimal("25.146200"), Decimal("55.228600"), 55),
        ("ANFL", "AUH-MSF", "1FTFW1E84PKD44120", "AUH-8-90211", "Ford", "F-150 XLT 4x4", 2024, "Commercial Pickup", "maintenance", Decimal("320"), Decimal("6900"), Decimal("185000"), 98400, 22, 14, "SLK-77109", Decimal("4100"), Decimal("6400"), Decimal("24.358800"), Decimal("54.513600"), 0),
        ("ANFL", "AAN-01", "JTFHX02P8N0044112", "AUH-5-33108", "Toyota", "HiAce Commercial", 2023, "Commercial Van", "available", Decimal("240"), Decimal("5200"), Decimal("128000"), 84100, 120, 88, "SLK-77115", Decimal("2950"), Decimal("3200"), Decimal("24.207500"), Decimal("55.744700"), 0),
        ("ANAT", "SHJ-IND", "KNMAT2MT9PP502110", "SHJ-3-61820", "Nissan", "Patrol Titanium", 2024, "SUV", "maintenance", Decimal("420"), Decimal("8900"), Decimal("230000"), 109500, 14, 11, "SLK-66101", Decimal("3600"), Decimal("7800"), Decimal("25.318900"), Decimal("55.412100"), 0),
        ("ANAT", "AJM-01", "5NPE34AF6PH881203", "AJM-2-19402", "Hyundai", "Sonata Hybrid", 2024, "EV / Hybrid", "available", Decimal("190"), Decimal("4100"), Decimal("108000"), 37600, 210, 180, "SLK-66108", Decimal("980"), Decimal("1150"), Decimal("25.405200"), Decimal("55.513600"), 0),
    ]
    veh_map: dict[str, FleetVehicle] = {}
    for c_code, b_code, vin, plate, make, model, yr, cat, status, d_rate, m_rate, cost, odo, ins_days, mulk_days, salik, fuel, maint, lat, lng, spd in vehicles_spec:
        veh = FleetVehicle(
            company_id=company_map[c_code].id,
            branch_id=branch_map[b_code].id,
            vin=vin,
            plate_number=plate,
            make=make,
            model=model,
            year=yr,
            category=cat,
            status=status,
            daily_rate_aed=d_rate,
            monthly_rate_aed=m_rate,
            purchase_cost_aed=cost,
            odometer_km=odo,
            insurance_expiry=today + timedelta(days=ins_days),
            mulkiya_expiry=today + timedelta(days=mulk_days),
            salik_tag=salik,
            fuel_expense_aed=fuel,
            maintenance_expense_aed=maint,
            telemetry_lat=lat,
            telemetry_lng=lng,
            telemetry_speed_kmh=spd,
            telemetry_is_simulated=True,
        )
        db.add(veh)
        await db.flush()
        veh_map[plate] = veh

    db.add_all(
        [
            FleetIncident(
                company_id=company_map["ANPM"].id,
                branch_id=branch_map["DXB-HQ"].id,
                vehicle_id=veh_map["DXB-P-44102"].id,
                incident_type="salik",
                amount_aed=Decimal("48.00"),
                incident_date=today - timedelta(days=2),
                description="Al Garhoud & Business Bay Salik tolls (12 crossings)",
                status="billed",
            ),
            FleetIncident(
                company_id=company_map["ANPM"].id,
                branch_id=branch_map["AUH-01"].id,
                vehicle_id=veh_map["AUH-12-77412"].id,
                incident_type="traffic_fine",
                amount_aed=Decimal("300.00"),
                incident_date=today - timedelta(days=4),
                description="Darb gate / Sheikh Zayed Rd speed alert — awaiting customer recharge",
                status="open",
            ),
        ]
    )

    # 3. Rental Contracts
    contracts_spec = [
        ("ANPM", "DXB-HQ", "CNT-2026-1001", "Emirates Horizon Logistics LLC", "DXB-P-44102", "Tariq Mansoor", "DXB-DL-99401", today - timedelta(days=10), today + timedelta(days=20), Decimal("450.00"), Decimal("2500.00"), "active"),
        ("ANPM", "AUH-01", "CNT-2026-1002", "Corniche Sovereign Hospitality Group", "AUH-12-77412", "Faisal Al Dhaheri", "AUH-DL-77210", today - timedelta(days=18), today - timedelta(days=1), Decimal("480.00"), Decimal("3000.00"), "overdue"),
        ("ANFL", "DXB-AQZ", "CNT-2026-2001", "Al Quoz Cold Chain Distribution LLC", "DXB-C-50114", "Hassan Raza", "DXB-DL-44102", today - timedelta(days=25), today + timedelta(days=65), Decimal("340.00"), Decimal("4000.00"), "active"),
    ]
    contract_map: dict[str, RentalContract] = {}
    for c_code, b_code, c_num, cust_name, plate, drv, lic, s_dt, e_dt, rate, dep, status in contracts_spec:
        days = max(1, (e_dt - s_dt).days)
        sub = (rate * Decimal(days)).quantize(Decimal("0.01"))
        vat = (sub * Decimal("0.05")).quantize(Decimal("0.01"))
        tot = sub + vat
        cnt = RentalContract(
            company_id=company_map[c_code].id,
            branch_id=branch_map[b_code].id,
            contract_number=c_num,
            customer_id=cust_map[cust_name].id,
            vehicle_id=veh_map[plate].id,
            driver_name=drv,
            driver_license_no=lic,
            start_date=s_dt,
            end_date=e_dt,
            daily_rate_aed=rate,
            deposit_aed=dep,
            subtotal_aed=sub,
            vat_amount_aed=vat,
            total_aed=tot,
            paid_aed=tot if status == "active" and c_code == "ANFL" else dep,
            status=status,
            handover_notes="Full 360-degree photo checklist completed; Salik tag verified.",
        )
        db.add(cnt)
        await db.flush()
        contract_map[c_num] = cnt

    # 4. Procurement Suppliers, Parts & POs
    suppliers_spec = [
        ("ANPM", "DXB-HQ", "Al Futtaim Genuine Spare Parts LLC", "CN-1129400", "100112233400003", "orders@afparts.ae", "+971 4 208 5500", "Dubai", "OEM Spare Parts", Decimal("94.5"), Decimal("11.0"), "verified"),
        ("ANFL", "AUH-MSF", "Abu Dhabi Heavy Tyre & Battery Trading", "CN-2291044", "100229104400003", "sales@adtyres.ae", "+971 2 551 3300", "Abu Dhabi", "Tyres & Batteries", Decimal("89.0"), Decimal("19.5"), "verified"),
        ("ANAT", "SHJ-IND", "Sharjah Precision Diagnostics & Consumables", "SHJ-441092", "100441092100003", "rfq@shjdiagnostics.ae", "+971 6 539 7700", "Sharjah", "Workshop Consumables", Decimal("86.5"), Decimal("24.0"), "verified"),
    ]
    sup_map: dict[str, ProcurementSupplier] = {}
    for c_code, b_code, name, lic, trn, email, phone, emirate, cat, sla, risk, status in suppliers_spec:
        sup = ProcurementSupplier(
            company_id=company_map[c_code].id,
            branch_id=branch_map[b_code].id,
            name=name,
            trade_license_no=lic,
            trn=trn,
            email=email,
            phone=phone,
            emirate=emirate,
            category=cat,
            sla_score=sla,
            risk_score=risk,
            onboarding_status=status,
        )
        db.add(sup)
        await db.flush()
        sup_map[name] = sup

    db.add_all(
        [
            ProcurementPart(
                company_id=company_map["ANPM"].id,
                branch_id=branch_map["DXB-HQ"].id,
                sku="OEM-BRK-530",
                name="BMW 530i Front Ceramic Brake Pad Kit",
                unit_cost_aed=Decimal("980.00"),
                stock_qty=14,
                reorder_level=5,
                supplier_id=sup_map["Al Futtaim Genuine Spare Parts LLC"].id,
            ),
            ProcurementPart(
                company_id=company_map["ANAT"].id,
                branch_id=branch_map["SHJ-IND"].id,
                sku="PAT-FILTER-88",
                name="Nissan Patrol Synthetic Oil & Filter Service Kit",
                unit_cost_aed=Decimal("420.00"),
                stock_qty=4,
                reorder_level=8,
                supplier_id=sup_map["Sharjah Precision Diagnostics & Consumables"].id,
            ),
        ]
    )

    po_1 = ProcurementPurchaseOrder(
        company_id=company_map["ANPM"].id,
        branch_id=branch_map["DXB-HQ"].id,
        po_number="PO-2026-0412",
        supplier_id=sup_map["Al Futtaim Genuine Spare Parts LLC"].id,
        rfq_ref="RFQ-DXB-091",
        requisition_notes="Quarterly brake & filter stock replenishment for DXB-HQ luxury fleet.",
        subtotal_aed=Decimal("24000.00"),
        vat_amount_aed=Decimal("1200.00"),
        total_aed=Decimal("25200.00"),
        status="pending_approval",
        grn_received=False,
        three_way_matched=False,
    )
    po_2 = ProcurementPurchaseOrder(
        company_id=company_map["ANAT"].id,
        branch_id=branch_map["SHJ-IND"].id,
        po_number="PO-2026-0415",
        supplier_id=sup_map["Sharjah Precision Diagnostics & Consumables"].id,
        rfq_ref="RFQ-SHJ-044",
        requisition_notes="Workshop diagnostic calibration kits and engine oil drums.",
        subtotal_aed=Decimal("16000.00"),
        vat_amount_aed=Decimal("800.00"),
        total_aed=Decimal("16800.00"),
        status="matched",
        grn_received=True,
        three_way_matched=True,
    )
    db.add_all([po_1, po_2])
    await db.flush()

    # 5. Workshop Job Cards
    db.add_all(
        [
            WorkshopJobCard(
                company_id=company_map["ANFL"].id,
                branch_id=branch_map["AUH-MSF"].id,
                job_number="JC-2026-301",
                vehicle_id=veh_map["AUH-8-90211"].id,
                technician_name="Bilal Al Zaabi",
                appointment_date=today,
                issue_description="100,000 km major preventive service, differential fluid & suspension check.",
                status="in_progress",
                labor_hours=Decimal("6.50"),
                labor_cost_aed=Decimal("1300.00"),
                parts_cost_aed=Decimal("2450.00"),
                total_cost_aed=Decimal("3750.00"),
                warranty_claim=False,
                qa_passed=False,
            ),
            WorkshopJobCard(
                company_id=company_map["ANAT"].id,
                branch_id=branch_map["SHJ-IND"].id,
                job_number="JC-2026-309",
                vehicle_id=veh_map["SHJ-3-61820"].id,
                technician_name="Samer Haddad",
                appointment_date=today - timedelta(days=1),
                issue_description="AC compressor replacement and cooling pressure test for UAE summer readiness.",
                status="qa_inspection",
                labor_hours=Decimal("4.00"),
                labor_cost_aed=Decimal("800.00"),
                parts_cost_aed=Decimal("3100.00"),
                total_cost_aed=Decimal("3900.00"),
                warranty_claim=True,
                qa_passed=False,
            ),
        ]
    )

    # 6. Finance Invoices & Payments (Explicitly local_pending_odoo until live Odoo sync)
    inv_1 = FinanceInvoice(
        company_id=company_map["ANPM"].id,
        branch_id=branch_map["DXB-HQ"].id,
        invoice_number="INV-ANPM-2026-0081",
        invoice_type="customer_invoice",
        customer_id=cust_map["Emirates Horizon Logistics LLC"].id,
        contract_id=contract_map["CNT-2026-1001"].id,
        issue_date=today - timedelta(days=10),
        due_date=today + timedelta(days=20),
        subtotal_aed=contract_map["CNT-2026-1001"].subtotal_aed,
        vat_rate=Decimal("5.00"),
        vat_amount_aed=contract_map["CNT-2026-1001"].vat_amount_aed,
        total_aed=contract_map["CNT-2026-1001"].total_aed,
        paid_aed=Decimal("5000.00"),
        status="partially_paid",
        sync_status="local_pending_odoo",
        bank_reconciled=False,
    )
    inv_2 = FinanceInvoice(
        company_id=company_map["ANPM"].id,
        branch_id=branch_map["AUH-01"].id,
        invoice_number="INV-ANPM-2026-0074",
        invoice_type="customer_invoice",
        customer_id=cust_map["Corniche Sovereign Hospitality Group"].id,
        contract_id=contract_map["CNT-2026-1002"].id,
        issue_date=today - timedelta(days=25),
        due_date=today - timedelta(days=5),
        subtotal_aed=contract_map["CNT-2026-1002"].subtotal_aed,
        vat_rate=Decimal("5.00"),
        vat_amount_aed=contract_map["CNT-2026-1002"].vat_amount_aed,
        total_aed=contract_map["CNT-2026-1002"].total_aed,
        paid_aed=Decimal("0.00"),
        status="overdue",
        sync_status="local_pending_odoo",
        bank_reconciled=False,
    )
    inv_3 = FinanceInvoice(
        company_id=company_map["ANAT"].id,
        branch_id=branch_map["SHJ-IND"].id,
        invoice_number="BILL-ANAT-2026-0032",
        invoice_type="vendor_bill",
        supplier_id=sup_map["Sharjah Precision Diagnostics & Consumables"].id,
        purchase_order_id=po_2.id,
        issue_date=today - timedelta(days=7),
        due_date=today + timedelta(days=23),
        subtotal_aed=Decimal("16000.00"),
        vat_rate=Decimal("5.00"),
        vat_amount_aed=Decimal("800.00"),
        total_aed=Decimal("16800.00"),
        paid_aed=Decimal("16800.00"),
        status="paid",
        sync_status="local_pending_odoo",
        bank_reconciled=True,
    )
    db.add_all([inv_1, inv_2, inv_3])
    await db.flush()

    db.add_all(
        [
            FinancePayment(
                company_id=company_map["ANPM"].id,
                branch_id=branch_map["DXB-HQ"].id,
                invoice_id=inv_1.id,
                payment_date=today - timedelta(days=8),
                amount_aed=Decimal("5000.00"),
                method="bank_transfer",
                reference_no="ENBD-FT-884120",
                reconciled=True,
            ),
            FinancePayment(
                company_id=company_map["ANAT"].id,
                branch_id=branch_map["SHJ-IND"].id,
                invoice_id=inv_3.id,
                payment_date=today - timedelta(days=3),
                amount_aed=Decimal("16800.00"),
                method="bank_transfer",
                reference_no="ADCB-FT-992011",
                reconciled=True,
            ),
        ]
    )

    # 7. Release 1.3 HR Employees, Attendance, Leave & WPS Payroll Run
    employees_spec = [
        ("ANPM", "DXB-HQ", "RENT", "UAE-EMP-101", "Khalid Al Nuaimi", "UAE", True, "Dubai Flagship Branch Manager", "unlimited", Decimal("22000"), Decimal("8500"), "784-1989-4410293-1", 420, None, None, "AE480260001015522019401", "2026101"),
        ("ANPM", "DXB-HQ", "RENT", "UAE-EMP-104", "Amina Al Suwaidi", "UAE", True, "Corporate Fleet Coordinator", "limited", Decimal("14500"), Decimal("5500"), "784-1995-7721094-2", 24, None, None, "AE480260001015522019404", "2026101"),
        ("ANPM", "AUH-01", "CORP", "UAE-EMP-112", "Rami Khoury", "Jordan", False, "Abu Dhabi Corporate Key Account Lead", "limited", Decimal("15000"), Decimal("6000"), "784-1991-3301928-4", 180, "201/2025/441209", 18, "AE190350001009921044112", "2026101"),
        ("ANFL", "DXB-AQZ", "TELE", "UAE-EMP-201", "Faisal Al Suwaidi", "UAE", True, "Fleet Operations Manager", "unlimited", Decimal("20500"), Decimal("7500"), "784-1988-5512093-3", 310, None, None, "AE770260001025522019201", "2026102"),
        ("ANFL", "AUH-MSF", "LEAS", "UAE-EMP-209", "Vikram Nair", "India", False, "Senior Fleet Maintenance Coordinator", "limited", Decimal("11000"), Decimal("4500"), "784-1990-9910283-7", 95, "101/2024/882019", 95, "AE770260001025522019209", "2026102"),
        ("ANAT", "SHJ-IND", "WKSHP", "UAE-EMP-301", "Reem Al Mansoori", "UAE", True, "Workshop Operations Supervisor", "unlimited", Decimal("18000"), Decimal("6500"), "784-1992-6612093-5", 260, None, None, "AE910240001035522019301", "2026103"),
        ("ANAT", "SHJ-IND", "WKSHP", "UAE-EMP-305", "Bilal Al Zaabi", "Egypt", False, "Master Automotive Diagnostician", "limited", Decimal("8500"), Decimal("3000"), "784-1993-1120944-9", 21, "301/2024/771204", 21, "AE910240001035522019305", "2026103"),
    ]
    emp_map: dict[str, HrEmployee] = {}
    for c_code, b_code, d_code, e_code, name, nat, is_em, title, ctype, basic, allow, eid, eid_days, visa, visa_days, iban, wps in employees_spec:
        emp = HrEmployee(
            company_id=company_map[c_code].id,
            branch_id=branch_map[b_code].id,
            department_id=dept_map[(c_code, d_code)].id if (c_code, d_code) in dept_map else None,
            employee_code=e_code,
            full_name=name,
            nationality=nat,
            is_emirati=is_em,
            job_title=title,
            contract_type=ctype,
            contract_start=today - timedelta(days=540),
            contract_end=(today + timedelta(days=190)) if ctype == "limited" else None,
            basic_salary_aed=basic,
            allowances_aed=allow,
            emirates_id_no=eid,
            emirates_id_expiry=today + timedelta(days=eid_days),
            visa_no=visa,
            visa_expiry=(today + timedelta(days=visa_days)) if visa_days is not None else None,
            labour_card_no=f"LC-{e_code}",
            labour_card_expiry=(today + timedelta(days=visa_days)) if visa_days is not None else None,
            bank_iban=iban,
            wps_routing_code=wps,
            status="active",
        )
        db.add(emp)
        await db.flush()
        emp_map[e_code] = emp

    db.add_all(
        [
            HrAttendanceLog(
                company_id=company_map["ANPM"].id,
                branch_id=branch_map["DXB-HQ"].id,
                employee_id=emp_map["UAE-EMP-101"].id,
                work_date=today,
                shift_name="UAE Flagship (08:30-17:30)",
                hours_worked=Decimal("8.50"),
                status="present",
            ),
            HrAttendanceLog(
                company_id=company_map["ANPM"].id,
                branch_id=branch_map["DXB-HQ"].id,
                employee_id=emp_map["UAE-EMP-104"].id,
                work_date=today,
                shift_name="UAE Flagship (08:30-17:30)",
                hours_worked=Decimal("8.00"),
                status="present",
            ),
            HrLeaveRequest(
                company_id=company_map["ANPM"].id,
                branch_id=branch_map["AUH-01"].id,
                employee_id=emp_map["UAE-EMP-112"].id,
                leave_type="annual",
                start_date=today + timedelta(days=14),
                end_date=today + timedelta(days=18),
                days_count=5,
                reason="Family travel (handover covered by DXB-HQ desk)",
                status="pending",
            ),
            HrPayrollRun(
                company_id=company_map["ANPM"].id,
                branch_id=None,
                period_month=today.strftime("%Y-%m"),
                employee_count=3,
                total_gross_aed=Decimal("71500.00"),
                total_deductions_aed=Decimal("0.00"),
                total_net_aed=Decimal("71500.00"),
                emiratisation_pct=Decimal("66.70"),
                wps_validation_status="ready_for_submission",
                wps_sif_preview="EDR,UAE-EMP-101,2026101,AE480260001015522019401,22000.00,8500.00,0.00\nEDR,UAE-EMP-104,2026101,AE480260001015522019404,14500.00,5500.00,0.00",
            ),
        ]
    )

    # 8. Release 1.4 Documents, Automation Workflows & Approvals
    db.add_all(
        [
            DocumentRecord(
                company_id=company_map["ANPM"].id,
                branch_id=branch_map["DXB-HQ"].id,
                doc_number="DOC-2026-001",
                doc_type="trade_licence",
                title="Emirates Horizon Logistics — DED Trade Licence",
                file_name="emirates_horizon_trade_licence.pdf",
                mime_type="application/pdf",
                file_size_bytes=248120,
                storage_path="/tmp/mobilityos_uploads/emirates_horizon_trade_licence.pdf",
                version=1,
                status="verified",
                ocr_language="en+ar",
                confidence_score=Decimal("96.40"),
                extracted_fields={
                    "company_name": "Emirates Horizon Logistics LLC",
                    "license_number": "CN-908112",
                    "emirate": "Dubai",
                    "trn": "100311220400003",
                },
                missing_fields=[],
                mismatches=[],
                raw_ocr_text="DUBAI ECONOMY & TOURISM | COMMERCIAL LICENCE CN-908112 | TRN 100311220400003",
                expiry_date=today + timedelta(days=140),
            ),
            DocumentRecord(
                company_id=company_map["ANPM"].id,
                branch_id=branch_map["AUH-01"].id,
                doc_number="DOC-2026-002",
                doc_type="vendor_invoice",
                title="Vendor Invoice — Brake Overhaul Parts (Mismatch Demo)",
                file_name="vendor_inv_8842.pdf",
                mime_type="application/pdf",
                file_size_bytes=142000,
                storage_path="/tmp/mobilityos_uploads/vendor_inv_8842.pdf",
                version=1,
                status="mismatch_flagged",
                ocr_language="en+ar",
                confidence_score=Decimal("88.20"),
                extracted_fields={
                    "invoice_number": "VINV-8842",
                    "subtotal_aed": 24500.00,
                    "vat_aed": 1225.00,
                    "total_aed": 25725.00,
                },
                missing_fields=[],
                mismatches=["Invoice subtotal AED 24,500.00 exceeds PO-2026-0412 subtotal AED 24,000.00 by AED 500.00"],
                raw_ocr_text="TAX INVOICE VINV-8842 | SUBTOTAL AED 24500.00 | VAT 5% AED 1225.00 | TOTAL AED 25725.00",
                expiry_date=None,
            ),
        ]
    )

    workflows_spec = [
        ("ANPM", "WF-INV-REMINDER", "Overdue Customer Invoice Reminder (WhatsApp/Email)", "finance.invoice.overdue", "n8n_wf_inv_01", True, True),
        ("ANPM", "WF-PO-APPROVAL", "Purchase Order Multi-Level Approval Routing", "procurement.po.submitted", "n8n_wf_po_02", True, True),
        ("ANPM", "WF-EXPIRY-GUARD", "Emirates ID, Visa, Insurance & Licence Expiry Guard", "compliance.expiry.upcoming", "n8n_wf_exp_03", True, False),
        ("ANFL", "WF-MAINT-PREDICT", "Preventive & Predictive Maintenance Scheduler", "fleet.maintenance.risk", "n8n_wf_mnt_04", True, False),
        ("ANAT", "WF-SUPPLIER-ONBOARD", "Supplier Trade Licence & TRN Onboarding Check", "procurement.supplier.created", "n8n_wf_sup_05", True, True),
    ]
    wf_map: dict[str, AutomationWorkflow] = {}
    for c_code, code, name, trig, n8n_id, active, req_app in workflows_spec:
        wf = AutomationWorkflow(
            company_id=company_map[c_code].id,
            code=code,
            name=name,
            trigger_event=trig,
            n8n_workflow_id=n8n_id,
            is_active=active,
            requires_human_approval=req_app,
            retry_limit=3,
        )
        db.add(wf)
        await db.flush()
        wf_map[code] = wf

    db.add_all(
        [
            AutomationExecution(
                company_id=company_map["ANPM"].id,
                branch_id=branch_map["DXB-HQ"].id,
                workflow_id=wf_map["WF-EXPIRY-GUARD"].id,
                trigger_payload={"scanned_employees": 3, "expiring_within_30d": 2},
                status="completed",
                attempts=1,
                signature_verified=True,
            ),
            AutomationExecution(
                company_id=company_map["ANPM"].id,
                branch_id=branch_map["AUH-01"].id,
                workflow_id=wf_map["WF-INV-REMINDER"].id,
                trigger_payload={"invoice_number": "INV-ANPM-2026-0074", "amount_aed": 9072.00},
                status="awaiting_approval",
                attempts=1,
                signature_verified=True,
            ),
        ]
    )

    db.add_all(
        [
            ApprovalRequest(
                company_id=company_map["ANPM"].id,
                branch_id=branch_map["DXB-HQ"].id,
                request_type="purchase_order_approval",
                resource_type="procurement_purchase_order",
                resource_id=str(po_1.id),
                requested_by_actor="Procurement Operations",
                amount_aed=po_1.total_aed,
                summary=f"Approve {po_1.po_number} for Al Futtaim Genuine Spare Parts LLC (AED 25,200.00 incl. 5% VAT)",
                payload={"po_number": po_1.po_number, "supplier": "Al Futtaim Genuine Spare Parts LLC"},
                status="pending",
            ),
            ApprovalRequest(
                company_id=company_map["ANPM"].id,
                branch_id=branch_map["AUH-01"].id,
                request_type="overdue_invoice_escalation",
                resource_type="finance_invoice",
                resource_id=str(inv_2.id),
                requested_by_actor="AI Finance Agent (Human Approval Required)",
                amount_aed=inv_2.total_aed,
                summary=f"Send formal payment reminder for overdue invoice {inv_2.invoice_number} (AED {inv_2.total_aed})",
                payload={"invoice_number": inv_2.invoice_number, "customer": "Corniche Sovereign Hospitality Group"},
                status="pending",
            ),
        ]
    )

    # 9. Release 1.5 External Connectors & RAG Knowledge Chunks
    connectors_spec = [
        ("ANPM", "odoo", "Odoo Community ERP (GL / AR / AP)", "http://odoo:8069", "jsonrpc_api_key", "sandbox_mode"),
        ("ANPM", "sap", "SAP S/4HANA Enterprise Adapter", None, "oauth2_client_credentials", "sandbox_mode"),
        ("ANPM", "n8n", "n8n Workflow Orchestration Engine", "http://n8n:5678", "hmac_sha256_webhook", "sandbox_mode"),
        ("ANPM", "whatsapp", "WhatsApp Business Cloud Adapter", None, "bearer_token", "sandbox_mode"),
        ("ANPM", "telematics", "UAE GPS / Telematics Stream Adapter", None, "api_key", "sandbox_mode"),
        ("ANPM", "payment_gateway", "UAE Payment Gateway (Checkout / Network Intl)", None, "api_key", "sandbox_mode"),
        ("ANPM", "wps", "UAE MoHRE WPS SIF Preparation Engine", None, "sftp_sif_validation", "sandbox_mode"),
    ]
    for c_code, prov, name, url, auth_m, status in connectors_spec:
        conn = ExternalConnector(
            company_id=company_map[c_code].id,
            provider=prov,
            display_name=name,
            base_url=url,
            auth_mode=auth_m,
            status=status,
            config_meta={"note": "Configured with sandbox/adapter interface; supply live credentials in .env to enable live sync."},
        )
        db.add(conn)
        await db.flush()
        db.add(
            IntegrationSyncLog(
                company_id=company_map[c_code].id,
                connector_id=conn.id,
                direction="outbound",
                entity_type="health_probe",
                status="simulated",
                message=f"{name} initialized in safe sandbox mode (no external credentials configured).",
                payload_summary={"provider": prov},
            )
        )

    rag_docs = [
        ("ANPM", None, "policy", "UAE-VAT-5PCT", "UAE Federal Decree-Law No. 8 (5% VAT Policy)", "Standard VAT rate across UAE car rentals, corporate leasing, vehicle repairs, and spare parts is 5.00% in AED. All tax invoices must carry a 15-digit UAE TRN and separate VAT line item."),
        ("ANPM", None, "policy", "UAE-LABOUR-EOSB", "UAE Labour Law End-of-Service & WPS Rules", "UAE Federal Decree-Law No. 33 prescribes 21 calendar days of basic salary per year for the first 5 years of service and 30 days per year thereafter, capped at 2 years total wage. Salaries are prepared as MoHRE WPS SIF files."),
        ("ANPM", None, "policy", "APPROVAL-MATRIX", "Al Noor Mobility Group Financial Approval Matrix", "Purchase orders above AED 15,000 require Branch Manager or Finance Controller approval. AI agents are strictly prohibited from executing payments, altering payroll, or posting GL entries without human approval."),
    ]
    for c_code, b_code, s_type, s_id, title, content in rag_docs:
        db.add(
            AiKnowledgeChunk(
                company_id=company_map[c_code].id,
                branch_id=branch_map[b_code].id if b_code else None,
                source_type=s_type,
                source_id=s_id,
                title=title,
                content=content,
                embedding=compute_text_embedding(f"{title} {content}"),
                metadata_json={"emirate": "UAE", "currency": "AED"},
            )
        )
