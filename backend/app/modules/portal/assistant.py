"""Deterministic bilingual EN/AR customer assistant engine using live UAE inventory & services."""

import re
from datetime import date, timedelta
from difflib import SequenceMatcher
from typing import Literal

from sqlalchemy import asc, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.operations import FleetVehicle, RentalContract, WorkshopJobCard
from app.models.organization import Branch
from app.models.portal import (
    PortalChatMessage,
    PortalCustomer,
    PortalEnquiry,
    PortalEnquiryEvent,
    ServiceCatalogueItem,
)
from app.modules.operations.availability import (
    derive_vehicle_specs,
    evaluate_vehicle_availability,
    group_by_vehicle_id,
    matches_category_filter,
)

_ARABIC_CHAR_RE = re.compile(r"[\u0600-\u06FF]")
_BUDGET_RE = re.compile(r"(?:under|below|max|less than|<=|أقل من|حد أقصى|تحت)\s*(?:aed|درهم)?\s*(\d{2,4})", re.I)

INTENT_KEYWORDS: dict[str, list[str]] = {
    "human_handoff": [
        "human", "agent", "person", "staff", "representative", "callback", "support",
        "talk to a human", "speak to someone", "موظف", "بشري", "تحدث", "الدعم", "خدمة العملاء", "اتصال",
    ],
    "available_cars": [
        "available", "cars", "car", "rent", "fleet", "suv", "sedan", "ev", "electric",
        "luxury", "economy", "van", "vans", "pickup", "pickups", "vehicle", "show me",
        "متاح", "سيارة", "سيارات", "إيجار", "تأجير", "دفع رباعي", "كهربائية", "فاخرة", "اقتصادية",
    ],
    "prices_quotes": [
        "price", "prices", "cost", "rate", "rates", "quote", "vat", "deposit", "weekly", "monthly",
        "سعر", "أسعار", "تكلفة", "عرض", "ضريبة", "تأمين", "يومي", "أسبوعي", "شهري",
    ],
    "services_prices": [
        "service", "workshop", "oil", "brake", "ac", "tyre", "tire", "battery", "detailing", "inspection",
        "صيانة", "ورشة", "زيت", "فرامل", "مكيف", "إطارات", "بطارية", "فحص", "تلميع",
    ],
    "maintenance_advice": [
        "maintenance", "interval", "schedule", "mulkiya", "rta", "summer", "warning light", "km",
        "جدول", "صيانة دورية", "ملكية", "تجديد", "صيف", "لمبة تحذير", "كم",
    ],
    "rental_documents": [
        "document", "documents", "passport", "emirates id", "eid", "licence", "license", "visa", "require", "requirements",
        "مستندات", "أوراق", "وثائق", "هوية", "جواز", "رخصة", "تأشيرة", "فيزا", "شروط",
    ],
    "branches_hours": [
        "branch", "branches", "location", "where", "address", "hours", "open", "dubai", "abu dhabi", "sharjah", "ajman", "al ain",
        "فرع", "فروع", "موقع", "عنوان", "ساعات", "مواعيد", "دبي", "أبوظبي", "الشارقة", "عجمان", "العين",
    ],
    "start_booking": [
        "book", "reserve", "booking", "start rental", "request", "حجز", "احجز", "طلب حجز", "طلب صيانة",
    ],
}


def detect_language(message: str, explicit: Literal["en", "ar", "auto"] = "auto") -> Literal["en", "ar"]:
    if explicit in ("en", "ar"):
        return explicit
    return "ar" if _ARABIC_CHAR_RE.search(message) else "en"


def classify_intent(message: str) -> str:
    low = message.lower().strip()
    tokens = re.findall(r"[\w\u0600-\u06FF]+", low)

    # Strong explicit match first for human handoff
    for kw in INTENT_KEYWORDS["human_handoff"]:
        if kw in low:
            return "human_handoff"

    scores: dict[str, float] = {k: 0.0 for k in INTENT_KEYWORDS}
    for intent, kws in INTENT_KEYWORDS.items():
        for kw in kws:
            if kw in low:
                scores[intent] += 2.5 if " " in kw else 1.5
                continue
            for tok in tokens:
                if len(tok) >= 4 and SequenceMatcher(None, tok, kw).ratio() >= 0.82:
                    scores[intent] += 0.8

    best_intent, best_score = max(scores.items(), key=lambda x: x[1])
    return best_intent if best_score >= 1.2 else "fallback"


async def _maybe_llm_reply(
    _message: str,
    _lang: Literal["en", "ar"],
    _context_summary: str,
) -> str | None:
    """Extension hook for optional LLM enhancement when ASSISTANT_LLM=true; disabled by default."""
    if not get_settings().ASSISTANT_LLM:
        return None
    return None


async def generate_assistant_reply(
    db: AsyncSession,
    *,
    customer: PortalCustomer,
    message: str,
    session_id: str,
    language_pref: Literal["en", "ar", "auto"] = "auto",
) -> tuple[str, Literal["en", "ar"], str, list[dict]]:
    """Run deterministic bilingual intent resolution using live DB records and return reply + chips."""
    lang = detect_language(message, language_pref)
    intent = classify_intent(message)
    low = message.lower()

    if intent == "human_handoff":
        recent = (
            await db.scalars(
                select(PortalChatMessage)
                .where(
                    PortalChatMessage.customer_id == customer.id,
                    PortalChatMessage.session_id == session_id,
                )
                .order_by(desc(PortalChatMessage.created_at))
                .limit(8)
            )
        ).all()
        transcript_lines = [f"[{m.role}] {m.content}" for m in reversed(recent)]
        transcript_lines.append(f"[user] {message}")
        transcript_text = "\n".join(transcript_lines)[:950]

        default_branch = await db.scalar(select(Branch).where(Branch.code == "DXB-HQ"))
        if default_branch is None:
            default_branch = await db.scalar(select(Branch).limit(1))

        if default_branch is not None:
            from datetime import UTC
            from datetime import datetime as dt_cls

            ref_code = f"ENQ-CHAT-{dt_cls.now(UTC).strftime('%Y%m%d%H%M%S')}"
            handoff_enq = PortalEnquiry(
                reference_code=ref_code,
                customer_id=customer.id,
                enquiry_type="general",
                status="submitted",
                company_id=default_branch.company_id,
                branch_id=default_branch.id,
                notes=f"Assistant Handoff Transcript:\n{transcript_text}",
                is_unread_admin=True,
                is_unread_customer=False,
            )
            db.add(handoff_enq)
            await db.flush()
            db.add(
                PortalEnquiryEvent(
                    enquiry_id=handoff_enq.id,
                    actor_type="customer",
                    actor_label=customer.name or customer.email,
                    event_type="human_handoff",
                    status_to="submitted",
                    note="Customer requested human advisor from portal assistant.",
                )
            )
            await db.flush()

            if lang == "ar":
                reply = f"تم تحويل محادثتك فوراً إلى فريق خدمة العملاء برقم مرجعي {ref_code}. سيتواصل معك مستشارنا خلال ساعات العمل عبر بوابة العملاء."
            else:
                reply = f"I have escalated your transcript to our UAE Customer Desk under reference {ref_code}. A coordinator will reply under My Enquiries shortly."
            chips = [
                {"label": "عرض طلباتي" if lang == "ar" else "View My Enquiries", "route": "/portal/enquiries"},
                {"label": "تصفح السيارات" if lang == "ar" else "Browse Cars", "route": "/portal/cars"},
            ]
            return reply, lang, intent, chips

    if intent == "available_cars":
        vehicles = (await db.scalars(select(FleetVehicle))).all()
        branches = {b.id: b for b in (await db.scalars(select(Branch))).all()}
        contracts_by_veh = group_by_vehicle_id((await db.scalars(select(RentalContract))).all())
        jobs_by_veh = group_by_vehicle_id((await db.scalars(select(WorkshopJobCard))).all())
        today = date.today()
        tomorrow = today + timedelta(days=1)

        requested_cat = None
        for cat in ("luxury", "economy", "suv", "ev", "sedan", "van", "pickup", "hatchback"):
            if cat in low:
                requested_cat = cat
                break
        if "فان" in message or "بيك" in message or "vans" in low or "pickups" in low:
            requested_cat = "vans_pickups"
        elif "فاخر" in message or "فخم" in message:
            requested_cat = "luxury"
        elif "اقتصاد" in message or "رخيص" in message:
            requested_cat = "economy"
        elif "دفع رباعي" in message:
            requested_cat = "suv"
        elif "كهربائ" in message:
            requested_cat = "ev"
        elif "سيدان" in message:
            requested_cat = "sedan"

        budget_match = _BUDGET_RE.search(message)
        max_budget = float(budget_match.group(1)) if budget_match else None

        avail_list = []
        for v in vehicles:
            br = branches.get(v.branch_id)
            if br is None:
                continue
            specs = derive_vehicle_specs(v)
            state, _, _, _ = evaluate_vehicle_availability(
                v,
                contracts=contracts_by_veh.get(v.id, []),
                workshop_jobs=jobs_by_veh.get(v.id, []),
                check_start=today,
                check_end=tomorrow,
            )
            if state != "available":
                continue
            if requested_cat and not matches_category_filter(v, specs["canonical_category"], requested_cat):
                continue
            if max_budget is not None and float(v.daily_rate_aed) > max_budget:
                continue
            avail_list.append((v, br))

        avail_list.sort(key=lambda item: float(item[0].daily_rate_aed))
        if not avail_list:
            reply = (
                "لا توجد سيارات مطابقة تماماً لهذه الشروط حالياً. يمكنك تعديل الفئة أو الميزانية أو التحدث مع فريقنا."
                if lang == "ar"
                else "No available cars matched those exact filters right now. Try adjusting your dates or budget, or tap Talk to a Human."
            )
        else:
            top = ", ".join(
                f"{v.year} {v.make} {v.model} ({br.emirate}, AED {float(v.daily_rate_aed):.0f}/d)"
                for v, br in avail_list[:4]
            )
            reply = (
                f"لدينا {len(avail_list)} سيارة متاحة الآن. أبرز الخيارات: {top}. يمكنك طلب الحجز مباشرة من صفحة السيارات."
                if lang == "ar"
                else f"We have {len(avail_list)} vehicles ready now. Top picks: {top}. Open the Cars tab to calculate a 5% VAT quote and request booking."
            )
        target_route = f"/portal/cars?category={requested_cat}" if requested_cat else "/portal/cars"
        chips = [
            {"label": "عرض السيارات المتاحة" if lang == "ar" else "Browse Available Cars", "route": target_route},
            {"label": "تحدث مع موظف" if lang == "ar" else "Talk to a Human", "prompt": "تحدث مع موظف" if lang == "ar" else "Talk to a human"},
        ]
        return reply, lang, intent, chips

    if intent == "prices_quotes":
        vehicles = (await db.scalars(select(FleetVehicle))).all()
        rates = sorted(float(v.daily_rate_aed) for v in vehicles) or [115.0, 950.0]
        reply = (
            f"تبدأ الأسعار اليومية من {rates[0]:.0f} درهم حتى {rates[-1]:.0f} درهم مع باقات أسبوعية (×6 أيام) وشهرية (×22 يوماً)، وتُطبق ضريبة القيمة المضافة 5% في الإمارات."
            if lang == "ar"
            else f"Daily rates currently range from AED {rates[0]:.0f} to AED {rates[-1]:.0f} (weekly = 6x daily, monthly = 22x daily), plus 5% UAE VAT and optional add-ons (GPS AED 25/d, Child Seat AED 35/d, Extra Driver AED 45/d, Full Insurance AED 75/d)."
        )
        chips = [
            {"label": "حاسبة عرض السعر" if lang == "ar" else "Calculate Instant Quote", "route": "/portal/cars"},
        ]
        return reply, lang, intent, chips

    if intent == "services_prices":
        services = (
            await db.scalars(
                select(ServiceCatalogueItem)
                .where(ServiceCatalogueItem.is_active.is_(True))
                .order_by(asc(ServiceCatalogueItem.sort_order))
            )
        ).all()
        if lang == "ar":
            sample = " • ".join(f"{s.name_ar} ({float(s.indicative_price_aed):.0f} درهم)" for s in services[:4])
            reply = f"نقدم {len(services)} باقات صيانة معتمدة في ورش الإمارات: {sample}. احجز موعد الصيانة مباشرة."
        else:
            sample = " • ".join(f"{s.name_en} (AED {float(s.indicative_price_aed):.0f})" for s in services[:4])
            reply = f"We offer {len(services)} workshop services across the UAE: {sample}. Book online anytime in Services."
        chips = [
            {"label": "حجز صيانة" if lang == "ar" else "Book a Service", "route": "/portal/services"},
        ]
        return reply, lang, intent, chips

    if intent == "maintenance_advice":
        reply = (
            "نوصي في أجواء الإمارات بتبديل الزيت كل 10,000 كم أو 6 أشهر، فحص البطارية والمكيف قبل الصيف، وتجديد الملكية قبل الانتهاء بـ 30 يوماً. راجع دليل الصيانة وحاسبة كراجي."
            if lang == "ar"
            else "For UAE climate: service synthetic oil every 10,000 km or 6 months, test AC & AGM batteries before summer, and renew RTA/ADNOC Mulkiya 30 days ahead. Check Maintenance & My Garage for renewal countdowns."
        )
        chips = [
            {"label": "دليل الصيانة وكراجي" if lang == "ar" else "Maintenance & My Garage", "route": "/portal/maintenance"},
        ]
        return reply, lang, intent, chips

    if intent == "rental_documents":
        reply = (
            "مستندات الاستئجار في الإمارات: للمقيمين (الهوية الإماراتية + رخصة قيادة إماراتية سارية)، وللزوار (جواز السفر + تأشيرة الزيارة + رخصة قيادة دولية معتمدة)، مع مبلغ تأمين مسترد من 1,500 درهم."
            if lang == "ar"
            else "Required UAE rental documents: UAE Residents need Emirates ID + valid UAE Driving Licence; Visitors need Passport + Visa/Entry Stamp + approved International Driving Permit, plus a refundable deposit starting from AED 1,500."
        )
        chips = [
            {"label": "استعراض السيارات" if lang == "ar" else "Browse Cars", "route": "/portal/cars"},
        ]
        return reply, lang, intent, chips

    if intent == "branches_hours":
        branches = (await db.scalars(select(Branch).order_by(Branch.code))).all()
        summary = ", ".join(f"{b.code} ({b.emirate})" for b in branches[:7])
        reply = (
            f"فروعنا في الإمارات: {summary}. ساعات العمل الرسمية: الإثنين – السبت 08:30 صباحاً إلى 08:30 مساءً، والأحد 10:00 صباحاً إلى 06:00 مساءً بتوقيت الإمارات."
            if lang == "ar"
            else f"Our 7 UAE branches: {summary}. Operating hours: Mon–Sat 08:30–20:30 GST, Sun 10:00–18:00 GST."
        )
        chips = [
            {"label": "حجز من فرع قريب" if lang == "ar" else "Find Cars by Branch", "route": "/portal/cars"},
        ]
        return reply, lang, intent, chips

    if intent == "start_booking":
        reply = (
            "يسعدنا بدء طلبك! اختر حجز سيارة إيجار أو حجز موعد صيانة، أو اطلب التحدث مع موظف."
            if lang == "ar"
            else "Happy to help you start! Choose whether you want to request a rental vehicle or book a workshop service."
        )
        chips = [
            {"label": "طلب حجز سيارة" if lang == "ar" else "Request Rental Car", "route": "/portal/cars"},
            {"label": "حجز صيانة" if lang == "ar" else "Book Service", "route": "/portal/services"},
            {"label": "تحدث مع موظف" if lang == "ar" else "Talk to a Human", "prompt": "تحدث مع موظف" if lang == "ar" else "Talk to a human"},
        ]
        return reply, lang, intent, chips

    llm_note = await _maybe_llm_reply(message, lang, "")
    if llm_note:
        return llm_note, lang, "llm_assisted", []

    fallback_reply = (
        "يمكنني مساعدتك في معرفة السيارات المتاحة، الأسعار مع ضريبة 5%، باقات الصيانة، المستندات المطلوبة، الفروع، أو تحويلك مباشرة لموظف خدمة العملاء."
        if lang == "ar"
        else "I can help with live UAE car availability, 5% VAT quotes, workshop service prices, required rental documents, branch hours, or connect you directly to a human coordinator."
    )
    chips = [
        {"label": "ما السيارات المتاحة في دبي؟" if lang == "ar" else "Available cars in Dubai", "prompt": "ما السيارات المتاحة في دبي؟" if lang == "ar" else "What cars are available?"},
        {"label": "أسعار الصيانة" if lang == "ar" else "Service prices", "prompt": "ما هي أسعار الصيانة؟" if lang == "ar" else "What are service prices?"},
        {"label": "تحدث مع موظف" if lang == "ar" else "Talk to a Human", "prompt": "تحدث مع موظف" if lang == "ar" else "Talk to a human"},
    ]
    return fallback_reply, lang, "fallback", chips
