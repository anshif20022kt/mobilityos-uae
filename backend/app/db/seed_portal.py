"""Idempotent seed for Release 2.2 service catalogue and synthetic customer portal enquiries."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.operations import FleetVehicle
from app.models.organization import Branch, Company
from app.models.portal import (
    PortalChatMessage,
    PortalCustomer,
    PortalEnquiry,
    PortalEnquiryEvent,
    PortalGarageVehicle,
    ServiceCatalogueItem,
)

SERVICE_CATALOGUE_SPEC: list[tuple[str, str, str, str, str, str, Decimal, int, int]] = [
    (
        "SRV-OIL-FILTER",
        "Synthetic Oil & Filter Service",
        "تغيير الزيت الاصطناعي والفلتر",
        "routine",
        "Full GCC-spec 5W-30/0W-20 synthetic oil change, OEM filter, and 24-point fluid top-up.",
        "تغيير زيت محرك اصطناعي بمواصفات خليجية مع فلتر أصلي وفحص شامل للسوائل.",
        Decimal("295.00"),
        45,
        10,
    ),
    (
        "SRV-BRAKE-PKG",
        "Brake Pad & Disc Service",
        "صيانة الفرامل والأقراص",
        "safety",
        "Front/rear OEM brake pad replacement, rotor skim check, caliper lubrication & brake fluid flush.",
        "استبدال فحمات الفرامل وفحص الأقراص وتنظيف الكاليبر وتبديل زيت الفرامل.",
        Decimal("680.00"),
        90,
        20,
    ),
    (
        "SRV-GCC-AC",
        "UAE Summer AC Cooling & Regas",
        "صيانة وشحن مكيف الصيف الخليجي",
        "climate",
        "Compressor pressure test, R134a/R1234yf gas recharge, cabin filter replacement & condenser wash.",
        "فحص ضغط الكمبريسور وإعادة تعبئة غاز التبريد وتنظيف المكثف وتبديل فلتر المقصورة.",
        Decimal("360.00"),
        60,
        30,
    ),
    (
        "SRV-TYRES-ALIGN",
        "4-Wheel Laser Alignment & Tyres",
        "ميزانية ليزر وفحص الإطارات",
        "tyres",
        "Computerized 4-wheel alignment, wheel balancing, valve stem check & GCC heat-rated tread audit.",
        "ضبط زوايا العجلات بالليزر وترصيص وفحص صلاحية الإطارات للحرارة العالية.",
        Decimal("320.00"),
        60,
        40,
    ),
    (
        "SRV-BATTERY-AGM",
        "High-Heat Battery Replacement",
        "تبديل بطارية عالية التحمل",
        "electrical",
        "Load test, alternator charge check & warranty-backed high-temperature UAE battery installation.",
        "فحص شحن البطارية والدينمو وتركيب بطارية مضمونة مقاومة لحرارة الصيف.",
        Decimal("490.00"),
        35,
        50,
    ),
    (
        "SRV-FULL-INSP",
        "Comprehensive 120-Point Inspection",
        "فحص شامل من 120 نقطة",
        "inspection",
        "Engine diagnostics, gearbox scan, suspension, underbody, AC output & road test with PDF report.",
        "فحص كمبيوتر شامل للمحرك والقير والتعليق والمكيف مع تقرير حالة مفصل.",
        Decimal("420.00"),
        90,
        60,
    ),
    (
        "SRV-PRE-TRIP",
        "Inter-Emirate / Desert Pre-Trip Check",
        "فحص ما قبل السفر والرحلات",
        "routine",
        "4WD transfer case, coolant freeze/boil check, tyre pressure calibration, wipers & emergency kit.",
        "فحص الدفع الرباعي وسوائل التبريد والإطارات والمكيف قبل الرحلات الطويلة.",
        Decimal("240.00"),
        45,
        70,
    ),
    (
        "SRV-MULKIYA-RTA",
        "RTA / ADNOC Mulkiya Renewal Concierge",
        "مساعدة تجديد الملكية والفحص الفني",
        "concierge",
        "Pre-inspection tuning, passing lane scheduling, insurance coordination & RTA Mulkiya renewal.",
        "تحضير المركبة للفحص الفني وحجز موعد المرور وإنجاز تجديد الملكية بسهولة.",
        Decimal("350.00"),
        120,
        80,
    ),
    (
        "SRV-VALET-DROP",
        "Door-to-Door Pickup & Drop Valet",
        "خدمة استلام وتوصيل السيارة",
        "concierge",
        "Insured recovery/valet pickup from home or office across Dubai, Abu Dhabi, Sharjah & Ajman.",
        "استلام وتوصيل مؤمّن من المنزل أو مقر العمل في جميع الإمارات المشمولة.",
        Decimal("150.00"),
        30,
        90,
    ),
    (
        "SRV-DETAILING",
        "Interior Steam & Ceramic Detailing",
        "تلميع نانو سيراميك وتنظيف داخلي",
        "detailing",
        "Leather conditioning, sand extraction, UV paint sealant & ozone cabin sanitization.",
        "تنظيف عميق للمقاعد الجلدية وإزالة الرمال وحماية الطلاء بطبقة سيراميك.",
        Decimal("550.00"),
        150,
        100,
    ),
]


async def seed_portal_records(db: AsyncSession) -> dict[str, int]:
    """Idempotently seed UAE service catalogue and clearly synthetic customer portal demo enquiries."""
    counts = {
        "services_added": 0,
        "portal_customers_added": 0,
        "enquiries_added": 0,
    }

    existing_services = {
        s.code: s for s in (await db.scalars(select(ServiceCatalogueItem))).all()
    }
    for (
        code,
        name_en,
        name_ar,
        category,
        desc_en,
        desc_ar,
        price_aed,
        dur_min,
        sort_order,
    ) in SERVICE_CATALOGUE_SPEC:
        if code in existing_services:
            continue
        db.add(
            ServiceCatalogueItem(
                code=code,
                name_en=name_en,
                name_ar=name_ar,
                category=category,
                description_en=desc_en,
                description_ar=desc_ar,
                indicative_price_aed=price_aed,
                duration_minutes=dur_min,
                sort_order=sort_order,
                is_active=True,
            )
        )
        counts["services_added"] += 1
    await db.flush()

    companies = {c.code: c for c in (await db.scalars(select(Company))).all()}
    branches = {b.code: b for b in (await db.scalars(select(Branch))).all()}
    if not {"ANPM", "ANFL", "ANAT"}.issubset(companies.keys()):
        return counts

    demo_customers_spec = [
        ("layla.demo@example.ae", "Layla Al Hashimi (Demo)"),
        ("faisal.fleet@example.com", "Faisal Bin Saeed (Demo)"),
        ("amna.dubai@test.invalid", "Amna Al Mulla (Demo)"),
        ("rashid.shj@example.org", "Rashid Al Suwaidi (Demo)"),
    ]
    cust_by_email = {
        c.email: c for c in (await db.scalars(select(PortalCustomer))).all()
    }
    for email, name in demo_customers_spec:
        if email not in cust_by_email:
            cust = PortalCustomer(email=email, name=name)
            db.add(cust)
            await db.flush()
            cust_by_email[email] = cust
            counts["portal_customers_added"] += 1

    # Add synthetic garage records for the first demo customer idempotently
    layla = cust_by_email["layla.demo@example.ae"]
    existing_plates = set(
        (
            await db.scalars(
                select(PortalGarageVehicle.plate_number).where(
                    PortalGarageVehicle.customer_id == layla.id
                )
            )
        ).all()
    )
    today = date.today()
    if "DXB-M-49201" not in existing_plates:
        db.add(
            PortalGarageVehicle(
                customer_id=layla.id,
                make="Lexus",
                model="ES 350",
                year=2024,
                plate_number="DXB-M-49201",
                mulkiya_expiry=today + timedelta(days=28),
                insurance_expiry=today + timedelta(days=42),
                odometer_km=34200,
                notes="Synthetic demo vehicle for maintenance & Mulkiya renewal countdowns.",
            )
        )
    if "AUH-9-31044" not in existing_plates:
        db.add(
            PortalGarageVehicle(
                customer_id=layla.id,
                make="Toyota",
                model="Land Cruiser Prado",
                year=2023,
                plate_number="AUH-9-31044",
                mulkiya_expiry=today + timedelta(days=195),
                insurance_expiry=today + timedelta(days=220),
                odometer_km=41800,
                notes="Family SUV maintained cleanly with RTA/ADNOC valid coverage.",
            )
        )

    vehicles = {
        v.plate_number: v for v in (await db.scalars(select(FleetVehicle))).all()
    }
    existing_refs = set(
        (await db.scalars(select(PortalEnquiry.reference_code))).all()
    )

    now = datetime.now(UTC)
    synthetic_enquiries = [
        {
            "ref": "ENQ-2026-0001",
            "email": "layla.demo@example.ae",
            "type": "rental",
            "status": "submitted",
            "company": "ANPM",
            "branch": "DXB-HQ",
            "plate": "DXB-L-81209",
            "s_off": 3,
            "e_off": 7,
            "add_ons": ["full_insurance", "extra_driver"],
            "notes": "Corporate VIP arrival at Dubai Marina HQ; child seat not needed.",
            "reply": None,
            "created_off_h": 5,
        },
        {
            "ref": "ENQ-2026-0002",
            "email": "amna.dubai@test.invalid",
            "type": "rental",
            "status": "under_review",
            "company": "ANPM",
            "branch": "DXB-HQ",
            "plate": "DXB-P-44102",
            "s_off": 5,
            "e_off": 10,
            "add_ons": ["gps"],
            "notes": "Confirming Business Bay pickup time at 10:00 GST.",
            "reply": "Our DXB-HQ Coordinator is verifying chauffeur handover availability.",
            "created_off_h": 14,
        },
        {
            "ref": "ENQ-2026-0003",
            "email": "faisal.fleet@example.com",
            "type": "rental",
            "status": "submitted",
            "company": "ANPM",
            "branch": "AUH-01",
            "plate": "AUH-12-77412",
            "s_off": 6,
            "e_off": 11,
            "add_ons": ["full_insurance"],
            "notes": "Corniche executive booking for Abu Dhabi summit week.",
            "reply": None,
            "created_off_h": 9,
        },
        {
            "ref": "ENQ-2026-0004",
            "email": "rashid.shj@example.org",
            "type": "service",
            "status": "submitted",
            "company": "ANAT",
            "branch": "SHJ-IND",
            "service_type": "SRV-GCC-AC",
            "make": "Toyota",
            "model": "Land Cruiser GXR",
            "year": 2023,
            "veh_plate": "SHJ-8-55120",
            "pref_off": 2,
            "notes": "AC cooling weaker at idle in midday Sharjah traffic.",
            "reply": None,
            "created_off_h": 4,
        },
        {
            "ref": "ENQ-2026-0005",
            "email": "amna.dubai@test.invalid",
            "type": "service",
            "status": "approved",
            "company": "ANAT",
            "branch": "AJM-01",
            "service_type": "SRV-OIL-FILTER",
            "make": "Nissan",
            "model": "Altima SV",
            "year": 2024,
            "veh_plate": "AJM-2-88410",
            "pref_off": 1,
            "notes": "40,000 km scheduled synthetic oil & filter service.",
            "reply": "Approved for Ajman workshop bay 2 tomorrow at 09:30 GST.",
            "created_off_h": 28,
        },
        {
            "ref": "ENQ-2026-0006",
            "email": "faisal.fleet@example.com",
            "type": "rental",
            "status": "completed",
            "company": "ANFL",
            "branch": "DXB-AQZ",
            "plate": "DXB-C-50114",
            "s_off": -10,
            "e_off": -6,
            "add_ons": [],
            "notes": "Weekly Al Quoz commercial SUV dispatch.",
            "reply": "Rental completed and VAT receipt closed cleanly.",
            "created_off_h": 260,
        },
        {
            "ref": "ENQ-2026-0007",
            "email": "layla.demo@example.ae",
            "type": "general",
            "status": "submitted",
            "company": "ANPM",
            "branch": "DXB-HQ",
            "notes": "Assistant human handoff: Looking for long-term 6-month executive lease options in Dubai.",
            "reply": None,
            "created_off_h": 2,
        },
        {
            "ref": "ENQ-2026-0008",
            "email": "rashid.shj@example.org",
            "type": "service",
            "status": "declined",
            "company": "ANAT",
            "branch": "SHJ-IND",
            "service_type": "SRV-DETAILING",
            "make": "Honda",
            "model": "Accord",
            "year": 2022,
            "veh_plate": "SHJ-3-90211",
            "pref_off": 0,
            "notes": "Same-day ceramic coating walk-in request.",
            "decline_reason": "Detailing curing booth is fully booked today; kindly select tomorrow or next week.",
            "created_off_h": 48,
        },
        {
            "ref": "ENQ-R23-0001",
            "email": "layla.demo@example.ae",
            "type": "rental",
            "status": "approved",
            "company": "ANPM",
            "branch": "DXB-HQ",
            "plate": "DXB-E-90011",
            "s_off": -2,
            "e_off": 2,
            "add_ons": ["full_insurance"],
            "notes": "Active Dubai Downtown EV rental — return countdown live in portal.",
            "reply": "Handover completed cleanly at DXB-HQ Lounge. Drive safely!",
            "created_off_h": 54,
        },
        {
            "ref": "ENQ-R23-0002",
            "email": "layla.demo@example.ae",
            "type": "rental",
            "status": "approved",
            "company": "ANPM",
            "branch": "AUH-01",
            "plate": "AUH-12-77412",
            "s_off": 15,
            "e_off": 19,
            "add_ons": ["gps", "extra_driver"],
            "notes": "Upcoming Abu Dhabi executive conference transfer booking.",
            "reply": "Confirmed for Yas Island concierge handover at 09:00 GST.",
            "created_off_h": 18,
        },
        {
            "ref": "ENQ-R23-0003",
            "email": "layla.demo@example.ae",
            "type": "rental",
            "status": "completed",
            "company": "ANPM",
            "branch": "DXB-HQ",
            "plate": "DXB-S-41208",
            "s_off": -35,
            "e_off": -30,
            "add_ons": ["gps"],
            "notes": "Completed hybrid business week rental.",
            "reply": "Vehicle returned clean; 5% VAT receipt archived.",
            "created_off_h": 860,
        },
        {
            "ref": "ENQ-R23-0004",
            "email": "layla.demo@example.ae",
            "type": "rental",
            "status": "completed",
            "company": "ANFL",
            "branch": "DXB-AQZ",
            "plate": "DXB-C-50114",
            "s_off": -68,
            "e_off": -63,
            "add_ons": ["full_insurance"],
            "notes": "Al Quoz SUV desert weekend family trip.",
            "reply": "Closed cleanly with full deposit release.",
            "created_off_h": 1650,
        },
        {
            "ref": "ENQ-R23-0005",
            "email": "layla.demo@example.ae",
            "type": "service",
            "status": "approved",
            "company": "ANAT",
            "branch": "SHJ-IND",
            "service_type": "SRV-GCC-AC",
            "make": "Lexus",
            "model": "ES 350",
            "year": 2024,
            "veh_plate": "DXB-M-49201",
            "pref_off": 0,
            "notes": "Summer AC cooling recharge & cabin filter swap in progress.",
            "reply": "Vehicle received in Bay 4; technician diagnostic inspection underway.",
            "created_off_h": 10,
        },
        {
            "ref": "ENQ-R23-0006",
            "email": "layla.demo@example.ae",
            "type": "service",
            "status": "completed",
            "company": "ANPM",
            "branch": "DXB-HQ",
            "service_type": "SRV-OIL-FILTER",
            "make": "Toyota",
            "model": "Land Cruiser Prado",
            "year": 2023,
            "veh_plate": "AUH-9-31044",
            "pref_off": -22,
            "notes": "40,000 km scheduled synthetic oil service & fluid check.",
            "reply": "QA passed — ready & collected cleanly.",
            "created_off_h": 540,
        },
    ]

    for row in synthetic_enquiries:
        if row["ref"] in existing_refs:
            continue
        cust = cust_by_email[row["email"]]
        comp = companies[row["company"]]
        br = branches[row["branch"]]
        veh = vehicles.get(row.get("plate", ""))

        s_date = today + timedelta(days=row["s_off"]) if "s_off" in row else None
        e_date = today + timedelta(days=row["e_off"]) if "e_off" in row else None
        quote_snap = None
        if veh and s_date and e_date:
            days = (e_date - s_date).days
            sub = float(veh.daily_rate_aed) * days
            vat = round(sub * 0.05, 2)
            quote_snap = {
                "days": days,
                "daily_rate_aed": float(veh.daily_rate_aed),
                "subtotal_aed": round(sub, 2),
                "vat_amount_aed": vat,
                "total_aed": round(sub + vat, 2),
                "vehicle_label": f"{veh.year} {veh.make} {veh.model}",
            }

        created_ts = now - timedelta(hours=row["created_off_h"])
        decided_ts = created_ts + timedelta(hours=3) if row["status"] in ("approved", "declined", "completed") else None

        enq = PortalEnquiry(
            reference_code=row["ref"],
            customer_id=cust.id,
            enquiry_type=row["type"],
            status=row["status"],
            company_id=comp.id,
            branch_id=br.id,
            vehicle_id=veh.id if veh else None,
            start_date=s_date,
            end_date=e_date,
            add_ons=row.get("add_ons"),
            quote_snapshot=quote_snap,
            service_type=row.get("service_type"),
            vehicle_make=row.get("make"),
            vehicle_model=row.get("model"),
            vehicle_year=row.get("year"),
            vehicle_plate=row.get("veh_plate"),
            preferred_date=(today + timedelta(days=row["pref_off"])) if "pref_off" in row else None,
            notes=row.get("notes"),
            admin_reply=row.get("reply"),
            decline_reason=row.get("decline_reason"),
            decided_at=decided_ts,
            is_unread_admin=row["status"] == "submitted",
            is_unread_customer=row["status"] in ("approved", "declined"),
            created_at=created_ts,
            updated_at=decided_ts or created_ts,
        )
        db.add(enq)
        await db.flush()

        db.add(
            PortalEnquiryEvent(
                enquiry_id=enq.id,
                actor_type="customer",
                actor_label=cust.name or cust.email,
                event_type="submitted",
                status_to="submitted",
                note=row.get("notes"),
                created_at=created_ts,
            )
        )
        if decided_ts is not None:
            db.add(
                PortalEnquiryEvent(
                    enquiry_id=enq.id,
                    actor_type="admin",
                    actor_label="Al Noor Operations Desk",
                    event_type=row["status"],
                    status_from="submitted",
                    status_to=row["status"],
                    note=row.get("reply") or row.get("decline_reason"),
                    created_at=decided_ts,
                )
            )
        counts["enquiries_added"] += 1

    # Seed one assistant chat greeting for Layla idempotently
    existing_chats = (
        await db.scalars(
            select(PortalChatMessage).where(PortalChatMessage.customer_id == layla.id)
        )
    ).all()
    if not existing_chats:
        db.add(
            PortalChatMessage(
                customer_id=layla.id,
                session_id="default",
                role="assistant",
                language="en",
                intent="welcome",
                content="Marhaba! Ask me about available UAE cars, 5% VAT quotes, workshop services, Mulkiya tips, or tap Talk to a Human anytime.",
                suggested_actions=[
                    {"label": "Available SUVs in Dubai", "prompt": "What SUVs are available in Dubai?"},
                    {"label": "Service Prices", "prompt": "What are your car service prices?"},
                    {"label": "Documents Required", "prompt": "What documents do I need to rent?"},
                ],
            )
        )

    await db.flush()
    return counts
