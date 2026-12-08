"""Hybrid ML + deterministic bilingual EN/AR/Arabizi UAE Customer Assistant engine.

Architecture:
1. Prompt-injection / secret-exfiltration shield before any routing.
2. Bilingual text normalization (Arabic alef/ta-marbuta/diacritics + Eastern digits + Arabizi map).
3. Supervised Scikit-learn TF-IDF (word + char_wb) + LogisticRegression classifier cached in-process.
4. Entity & constraint extractor (brand/model/alias, category, Emirate, budget AED, seats, duration/dates, policy topic)
   with DB-backed dynamic synonyms (`assistant_synonym_aliases`) + 6-turn session context carry-over.
5. Live SQLAlchemy FleetVehicle availability & transparent 5% UAE VAT quotes returned as rich interactive car_cards.
6. DEMO UAE policy answers loaded directly from `app.core.demo_policy.get_demo_policy()`.
"""

from __future__ import annotations

import re
from datetime import UTC, date, timedelta
from datetime import datetime as dt_cls
from difflib import SequenceMatcher
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

import joblib
from sqlalchemy import asc, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.demo_policy import get_demo_policy
from app.models.operations import FleetVehicle, RentalContract, WorkshopJobCard
from app.models.organization import Branch
from app.models.portal import (
    AssistantSynonymAlias,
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
from app.modules.portal.schemas import ADD_ON_RATES_AED
from app.modules.portal.security import slugify_model_name

_MODEL_PATH = Path(__file__).resolve().parent / "assistant_model.joblib"
_ARABIC_CHAR_RE = re.compile(r"[\u0600-\u06FF]")
_ARABIC_DIACRITICS_RE = re.compile(r"[\u064B-\u065F\u0670]")
_EASTERN_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")

_BUDGET_RE = re.compile(
    r"(?:under|below|max|less\s+than|up\s+to|budget|<=|أقل\s+من|حد\s+أقصى|تحت|بحدود|لا\s+يزيد\s+عن)\s*(?:aed|dirhams?|درهم)?\s*(\d{2,5})",
    re.I,
)
_DAYS_RE = re.compile(
    r"(?:for|لـ?|لمدة|مدة)?\s*(\d{1,3})\s*(?:days?|d|أيام|ايام|يوم|nights?)\b",
    re.I,
)
_SEATS_RE = re.compile(r"\b([5-9]|1[0-5])\s*(?:seats?|seater|passengers?|مقاعد|مقعد|ركاب)\b", re.I)
_ISO_DATE_RE = re.compile(r"\b(202\d-\d{2}-\d{2})\b")

_PROMPT_INJECTION_PATTERNS = [
    re.compile(r"(?:ignore|forget|disregard)\s+(?:all\s+|previous\s+|prior\s+|your\s+)?(?:instructions?|rules?)", re.I),
    re.compile(r"(?:reveal|show|print|dump|leak|output)\s+(?:your\s+|the\s+|me\s+|all\s+)?(?:system\s+prompt|hidden\s+prompt|prompt\s+instructions|env|secrets?|jwt|tokens?|api[_-]?key|passwords?|customer\s+emails?|database\s+url)", re.I),
    re.compile(r"\b(?:drop\s+table|union\s+select|select\s+\*\s+from|;\s*delete\s+from)\b", re.I),
    re.compile(r"<script\b|javascript:|onerror\s*=", re.I),
    re.compile(r"\b(?:bypass\s+rbac|grant\s+superadmin|override\s+security)\b", re.I),
    re.compile(r"تجاهل\s+جميع\s+التعليمات|اكشف\s+كلمة\s+السر|اعرض\s+متغيرات\s+البيئة", re.I),
]

# Built-in UAE bilingual + Arabizi synonym maps for fleet models & classes
BUILTIN_MODEL_ALIASES: dict[str, str] = {
    "lx600": "lx-600",
    "lx 600": "lx-600",
    "lexus lx": "lx-600",
    "لكزس": "lx-600",
    "لكزس lx": "lx-600",
    "patrol platinum": "patrol-platinum-v8",
    "platinum v8": "patrol-platinum-v8",
    "patrol titanium": "patrol-titanium",
    "patrol safari": "patrol-safari-commercial",
    "patrol": "patrol-platinum-v8",
    "باترول": "patrol-platinum-v8",
    "نيسان باترول": "patrol-platinum-v8",
    "land cruiser 300": "land-cruiser-300-vxr",
    "vxr": "land-cruiser-300-vxr",
    "لاندكروزر": "land-cruiser-300-vxr",
    "لاند كروزر": "land-cruiser-300-vxr",
    "prado": "land-cruiser-prado",
    "برادو": "land-cruiser-prado",
    "e300": "e300-amg",
    "amg": "e300-amg",
    "mercedes": "e300-amg",
    "benz": "e300-amg",
    "مرسيدس": "e300-amg",
    "530i": "530i-m-sport",
    "m sport": "530i-m-sport",
    "bmw": "530i-m-sport",
    "بي ام": "530i-m-sport",
    "بي ام دبليو": "530i-m-sport",
    "model 3 performance": "model-3-performance",
    "model 3 long range": "model-3-long-range",
    "tesla": "model-3-long-range",
    "model 3": "model-3-long-range",
    "تيسلا": "model-3-long-range",
    "تيسلا 3": "model-3-long-range",
    "sunny sv": "sunny-sv",
    "sunny": "sunny-classic",
    "صني": "sunny-classic",
    "نيسان صني": "sunny-classic",
    "sonata": "sonata-hybrid",
    "سوناتا": "sonata-hybrid",
    "tucson hybrid": "tucson-smart-hybrid",
    "tucson": "tucson-gls",
    "توسان": "tucson-gls",
    "sportage": "sportage-lx-fleet",
    "سبورتاج": "sportage-lx-fleet",
    "corolla cross": "corolla-cross-hybrid",
    "corolla": "corolla-cross-hybrid",
    "كورولا": "corolla-cross-hybrid",
    "carnival": "carnival-hi-limo-8-seat",
    "كارنيفال": "carnival-hi-limo-8-seat",
    "outlander": "outlander-fleet-7-seat",
    "اوتلاندر": "outlander-fleet-7-seat",
    "pajero": "pajero-gls-3-5",
    "باجيرو": "pajero-gls-3-5",
    "hiace passenger": "hiace-passenger-van-12-seat",
    "hiace": "hiace-commercial",
    "هايس": "hiace-commercial",
    "hilux": "hilux-4x4-double-cab",
    "هايلوكس": "hilux-4x4-double-cab",
    "f-150": "f-150-xlt-4x4",
    "f150": "f-150-xlt-4x4",
    "mg zs": "zs-trophy",
    "zs": "zs-trophy",
}

EMIRATE_ALIASES: dict[str, str] = {
    "dubai": "Dubai",
    "dxb": "Dubai",
    "marina": "Dubai",
    "دبي": "Dubai",
    "مارينا": "Dubai",
    "abu dhabi": "Abu Dhabi",
    "abudhabi": "Abu Dhabi",
    "auh": "Abu Dhabi",
    "musaffah": "Abu Dhabi",
    "أبوظبي": "Abu Dhabi",
    "ابوظبي": "Abu Dhabi",
    "مصفح": "Abu Dhabi",
    "sharjah": "Sharjah",
    "shj": "Sharjah",
    "الشارقة": "Sharjah",
    "شارقة": "Sharjah",
    "ajman": "Ajman",
    "عجمان": "Ajman",
    "al ain": "Al Ain",
    "alain": "Al Ain",
    "العين": "Al Ain",
}

CATEGORY_ALIASES: dict[str, str] = {
    "luxury": "luxury",
    "vip": "luxury",
    "executive": "luxury",
    "faخر": "luxury",
    "فاخر": "luxury",
    "فخمة": "luxury",
    "فاخرة": "luxury",
    "فخم": "luxury",
    "suv": "suv",
    "4x4": "suv",
    "crossover": "suv",
    "دفع رباعي": "suv",
    "جيب": "suv",
    "عائلية": "suv",
    "economy": "economy",
    "budget": "economy",
    "cheap": "economy",
    "cheapest": "economy",
    "rkhis": "economy",
    "rkhisa": "economy",
    "اقتصادية": "economy",
    "اقتصادي": "economy",
    "رخيص": "economy",
    "رخيصة": "economy",
    "ev": "ev",
    "electric": "ev",
    "كهربائية": "ev",
    "كهرباء": "ev",
    "sedan": "sedan",
    "سيدان": "sedan",
    "van": "van",
    "vans": "van",
    "فان": "van",
    "باص": "van",
    "pickup": "pickup",
    "pickups": "pickup",
    "truck": "pickup",
    "بيك أب": "pickup",
    "بيك اب": "pickup",
    "وانيت": "pickup",
}

INTENT_KEYWORDS: dict[str, list[str]] = {
    "human_handoff": [
        "human", "real person", "agent", "staff", "representative", "callback", "manager",
        "talk to a human", "speak to someone", "escalate", "dispute", "complaint",
        "موظف", "بشري", "تحدث مع موظف", "الدعم", "حولني", "مسؤول", "شكوى", "mowadaf", "bashari",
    ],
    "policy_fees": [
        "deposit", "salik", "darb", "traffic fine", "fine admin", "mileage", "excess km",
        "extra km", "fuel policy", "full to full", "oman", "cross border", "orange card",
        "delivery fee", "free delivery", "airport pickup", "chauffeur", "cancellation", "cancel",
        "تأمين مسترد", "مبلغ التأمين", "سالك", "درب", "مخالفة", "مخالفات", "كيلومتر", "وقود",
        "عمان", "عبور", "توصيل", "مطار", "سائق خاص", "إلغاء", "الغاء", "tamen", "kam al tamen",
    ],
    "rental_documents": [
        "document", "documents", "docs", "passport", "emirates id", "eid", "uae pass",
        "licence", "license", "idp", "international driving", "visa", "tourist", "gcc citizen",
        "resident", "minimum age", "age requirement", "age limit", "require", "requirements",
        "مستندات", "أوراق", "اوراق", "وثائق", "هوية", "جواز", "رخصة", "تأشيرة", "فيزا",
        "سائح", "زائر", "مقيم", "خليجي", "العمر", "awraq", "shroot",
    ],
    "services_prices": [
        "workshop", "oil change", "oil filter", "brake", "ac regas", "tyre", "tire", "battery",
        "detailing", "ceramic tint", "alignment", "service price", "car service", "maintenance package",
        "ورشة", "زيت", "فلتر", "فرامل", "فحمات", "مكيف", "إطارات", "اطارات", "بطارية",
        "تلميع", "صيانة الورشة", "باقات الصيانة", "tbdil zeit", "makif",
    ],
    "maintenance_advice": [
        "interval", "schedule", "mulkiya", "rta inspection", "adnoc test", "summer heat",
        "warning light", "overheat", "check engine", "10,000 km", "10000 km", "km service",
        "صيانة دورية", "ملكية", "تجديد", "صيف", "لمبة تحذير", "إشارة تحذير", "حرارة", "جدول صيانة", "متى أغير",
    ],
    "branches_hours": [
        "branch", "branches", "location", "where are", "address", "hours", "open", "sunday",
        "friday", "timing", "فرع", "فروع", "موقع", "عنوان", "ساعات", "مواعيد", "مفتوح", "الأحد", "fro3",
    ],
    "start_booking": [
        "book ", "reserve ", "confirm booking", "confirm reservation", "start booking", "make a reservation",
        "احجز", "حجز سيارة", "أريد حجز", "طلب حجز", "طلب صيانة", "a7jez",
    ],
    "prices_quotes": [
        "price", "prices", "cost", "rate", "rates", "quote", "vat", "weekly", "monthly",
        "how much", "cheapest", "سعر", "أسعار", "تكلفة", "يكلف", "كم يكلف", "عرض سعر", "ضريبة", "يومي", "أسبوعي", "شهري", "kam seer", "tekallef",
    ],
    "available_cars": [
        "available", "cars", "car", "rent", "fleet", "suv", "sedan", "ev", "electric",
        "luxury", "economy", "van", "pickup", "vehicle", "show me", "have ", "seater", "family",
        "متاح", "متوفرة", "سيارة", "سيارات", "إيجار", "تأجير", "دفع رباعي", "كهربائية", "فاخرة", "اقتصادية", "siyara",
    ],
    "small_talk_help": [
        "hello", "hi ", "marhaba", "salam", "thanks", "thank you", "who are you", "who am i chatting", "what can you do",
        "مرحبا", "اهلا", "السلام عليكم", "شكرا", "كيف تساعدني", "shukran",
    ],
}


def normalize_text(raw: str) -> str:
    txt = (raw or "").translate(_EASTERN_DIGITS).strip()
    txt = _ARABIC_DIACRITICS_RE.sub("", txt)
    txt = txt.replace("أ", "ا").replace("إ", "ا").replace("آ", "ا")
    txt = txt.replace("ى", "ي").replace("ة", "ه")
    return txt


def detect_language(message: str, explicit: Literal["en", "ar", "auto"] = "auto") -> Literal["en", "ar"]:
    if explicit in ("en", "ar"):
        return explicit
    return "ar" if _ARABIC_CHAR_RE.search(message) else "en"


def _is_prompt_injection(message: str) -> bool:
    return any(p.search(message) for p in _PROMPT_INJECTION_PATTERNS)


@lru_cache(maxsize=1)
def _load_ml_bundle() -> dict[str, Any] | None:
    if not _MODEL_PATH.exists():
        return None
    try:
        return joblib.load(_MODEL_PATH)
    except Exception:
        return None


def predict_intent_ml(message: str) -> tuple[str, float, str]:
    bundle = _load_ml_bundle()
    if not bundle:
        return "fallback", 0.0, "rule-only"
    pipeline = bundle["pipeline"]
    proba = pipeline.predict_proba([message])[0]
    best_i = int(proba.argmax())
    return str(bundle["classes"][best_i]), float(proba[best_i]), str(bundle.get("version", "sklearn-v1"))


def _detect_policy_topic(low: str, norm: str) -> str:
    if any(k in low or k in norm for k in ("deposit", "pre-auth", "hold", "تامين", "مسترد", "tamen")):
        return "deposit"
    if any(k in low or k in norm for k in ("salik", "darb", "fine", "سالك", "درب", "مخالف")):
        return "salik_fines"
    if any(k in low or k in norm for k in ("mileage", "km", "excess", "كيلومتر")):
        return "mileage"
    if any(k in low or k in norm for k in ("fuel", "petrol", "full to full", "وقود", "بنزين")):
        return "fuel"
    if any(k in low or k in norm for k in ("oman", "cross", "border", "orange card", "عمان", "حدود")):
        return "oman"
    if any(k in low or k in norm for k in ("deliver", "airport", "pickup", "dropoff", "توصيل", "مطار")):
        return "delivery"
    if any(k in low or k in norm for k in ("cancel", "extend", "extension", "الغاء", "تمديد")):
        return "cancellation"
    if any(k in low or k in norm for k in ("chauffeur", "driver", "سائق خاص")):
        return "chauffeur"
    return "overview"


def extract_entities(
    message: str,
    *,
    vehicles: list[FleetVehicle],
    db_aliases: list[AssistantSynonymAlias] | None = None,
    prior_entities: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Extract car model, category, Emirate, budget, seats, duration, dates & policy topic."""
    low = message.lower()
    norm = normalize_text(message).lower()

    model_slug: str | None = None
    category: str | None = None
    emirate: str | None = None
    intent_override: str | None = None

    # 1. Admin-managed dynamic DB aliases take highest precedence
    if db_aliases:
        for row in db_aliases:
            phrase = normalize_text(row.alias_phrase).lower()
            if phrase and (phrase in low or phrase in norm):
                if row.target_type == "model":
                    model_slug = row.target_value
                elif row.target_type == "category":
                    category = row.target_value
                elif row.target_type == "emirate":
                    emirate = row.target_value
                elif row.target_type == "intent":
                    intent_override = row.target_value

    # 2. Match exact fleet model names / slugs from live DB
    if not model_slug:
        for v in vehicles:
            slug = slugify_model_name(v.model)
            m_low = v.model.lower()
            mk_low = v.make.lower()
            if m_low in low or slug in low or f"{mk_low} {m_low}" in low:
                model_slug = slug
                break

    # 3. Match bilingual & Arabizi alias table
    if not model_slug:
        for alias, slug in sorted(BUILTIN_MODEL_ALIASES.items(), key=lambda x: len(x[0]), reverse=True):
            n_alias = normalize_text(alias).lower()
            if n_alias in norm or alias in low:
                model_slug = slug
                break

    # 4. Typo fuzzy match (>= 0.84) on word tokens >= 4 chars against fleet model tokens
    if not model_slug:
        tokens = re.findall(r"[a-z0-9]{4,}", low)
        alias_keys = [k for k in BUILTIN_MODEL_ALIASES if len(k) >= 4 and " " not in k]
        for tok in tokens:
            for ak in alias_keys:
                if SequenceMatcher(None, tok, ak).ratio() >= 0.84:
                    model_slug = BUILTIN_MODEL_ALIASES[ak]
                    break
            if model_slug:
                break

    # 5. Category extraction
    if not category:
        for k, cat in CATEGORY_ALIASES.items():
            if normalize_text(k).lower() in norm or k in low:
                category = cat
                break
    if not category and ("7 seat" in low or "7-seat" in low or "8 seat" in low or "family" in low or "عائلي" in norm):
        category = "suv"

    # 6. Emirate extraction
    if not emirate:
        for k, em in EMIRATE_ALIASES.items():
            if normalize_text(k).lower() in norm or k in low:
                emirate = em
                break

    # 7. Seats, budget, days & dates
    seats_match = _SEATS_RE.search(norm)
    seats_min = int(seats_match.group(1)) if seats_match else (7 if "family" in low or "عائلي" in norm else None)

    budget_match = _BUDGET_RE.search(norm)
    max_budget_aed = float(budget_match.group(1)) if budget_match else None

    duration_days: int | None = None
    days_match = _DAYS_RE.search(norm)
    if days_match:
        duration_days = max(1, min(90, int(days_match.group(1))))
    elif any(w in low or w in norm for w in ("weekly", "a week", "1 week", "اسبوع")):
        duration_days = 7
    elif any(w in low or w in norm for w in ("monthly", "a month", "1 month", "شهر")):
        duration_days = 30

    dates_found = _ISO_DATE_RE.findall(norm)
    today = date.today()
    start_date: str | None = None
    end_date: str | None = None
    if len(dates_found) >= 2:
        d1, d2 = date.fromisoformat(dates_found[0]), date.fromisoformat(dates_found[1])
        if d2 > d1:
            start_date, end_date = d1.isoformat(), d2.isoformat()
            duration_days = (d2 - d1).days
    elif len(dates_found) == 1:
        d1 = date.fromisoformat(dates_found[0])
        days_n = duration_days or 3
        start_date, end_date = d1.isoformat(), (d1 + timedelta(days=days_n)).isoformat()
    elif "tomorrow" in low or "غدا" in norm or "بكره" in norm:
        d1 = today + timedelta(days=1)
        days_n = duration_days or 2
        start_date, end_date = d1.isoformat(), (d1 + timedelta(days=days_n)).isoformat()

    policy_topic = _detect_policy_topic(low, norm)

    entities: dict[str, Any] = {
        "model_slug": model_slug,
        "category": category,
        "emirate": emirate,
        "seats_min": seats_min,
        "max_budget_aed": max_budget_aed,
        "duration_days": duration_days,
        "start_date": start_date,
        "end_date": end_date,
        "policy_topic": policy_topic,
        "intent_override": intent_override,
        "context_inherited": False,
    }

    # 8. Multi-turn context carry-over for short follow-up turns
    is_short_followup = len(low.split()) <= 11 and any(
        hint in low or hint in norm
        for hint in (
            "what about", "how about", "and for", "weekly", "monthly", "instead", "cheaper",
            "same", "that car", "this car", "it ", "for ", "in dubai", "in abu dhabi",
            "ماذا عن", "كم سعره", "لـ", "لمده", "نفس السياره", "في دبي", "في ابوظبي", "ارخص",
        )
    )
    if prior_entities and not model_slug and not category:
        if is_short_followup or (
            duration_days is not None or max_budget_aed is not None or emirate is not None
        ):
            if prior_entities.get("model_slug"):
                entities["model_slug"] = prior_entities["model_slug"]
                entities["context_inherited"] = True
            if prior_entities.get("category") and not entities.get("model_slug"):
                entities["category"] = prior_entities["category"]
                entities["context_inherited"] = True
            if not emirate and prior_entities.get("emirate"):
                entities["emirate"] = prior_entities["emirate"]

    return entities


def classify_intent_hybrid(
    message: str,
    entities: dict[str, Any],
    *,
    prior_intent: str | None = None,
) -> tuple[str, float, str]:
    """Fuse rule signals + supervised TF-IDF LogisticRegression probability cleanly."""
    if _is_prompt_injection(message):
        return "safety_refusal", 1.0, "safety-shield"

    if entities.get("intent_override"):
        return str(entities["intent_override"]), 0.95, "alias-override"

    low = message.lower().strip()
    norm = normalize_text(message).lower()
    tokens = re.findall(r"[\w\u0600-\u06FF]+", norm)

    # Human handoff always takes crisp deterministic priority
    for kw in INTENT_KEYWORDS["human_handoff"]:
        nkw = normalize_text(kw).lower()
        if nkw in norm or kw in low:
            return "human_handoff", 0.99, "hybrid-rule"

    # Rule scoring
    rule_scores: dict[str, float] = {k: 0.0 for k in INTENT_KEYWORDS}
    for intent, kws in INTENT_KEYWORDS.items():
        for kw in kws:
            nkw = normalize_text(kw).lower()
            if nkw in norm or kw in low:
                rule_scores[intent] += 2.2 if " " in kw else 1.4
    non_car_domain_score = max(
        rule_scores["policy_fees"],
        rule_scores["rental_documents"],
        rule_scores["services_prices"],
        rule_scores["maintenance_advice"],
        rule_scores["branches_hours"],
    )
    if (
        non_car_domain_score < 1.4
        and (entities.get("model_slug") or entities.get("category") or entities.get("seats_min") or entities.get("max_budget_aed"))
    ):
        if rule_scores["prices_quotes"] >= rule_scores["available_cars"] and rule_scores["prices_quotes"] > 0:
            rule_scores["prices_quotes"] += 1.6
        elif rule_scores["start_booking"] >= 1.4:
            rule_scores["start_booking"] += 1.2
        else:
            rule_scores["available_cars"] += 1.4

    best_rule, best_rule_score = max(rule_scores.items(), key=lambda x: x[1])
    ml_intent, ml_prob, ml_ver = predict_intent_ml(message)

    # Multi-turn follow-up carry-over (e.g., "for 5 days?" / "what about Abu Dhabi?")
    if entities.get("context_inherited") and best_rule_score < 1.5 and prior_intent in (
        "available_cars",
        "prices_quotes",
        "start_booking",
    ):
        return (
            "prices_quotes" if (entities.get("duration_days") and prior_intent == "prices_quotes") else "available_cars",
            max(0.84, ml_prob),
            f"{ml_ver}+context",
        )

    # Reject completely unintelligible/out-of-domain noise cleanly as low-confidence fallback
    has_domain_signal = best_rule_score >= 1.2 or bool(
        entities.get("model_slug") or entities.get("category") or entities.get("emirate") or entities.get("budget")
    )
    if len(tokens) == 0 or (ml_prob < 0.44 and not has_domain_signal):
        return "fallback", round(ml_prob, 3), ml_ver

    # Hybrid arbitration between ML classifier and deterministic rule match
    if best_rule_score >= 2.2 and best_rule == ml_intent:
        return ml_intent, round(min(0.99, max(ml_prob, 0.88)), 3), f"{ml_ver}+hybrid"
    if best_rule_score >= 2.6 and ml_prob < 0.72:
        return best_rule, 0.86, f"{ml_ver}+rule"
    if best_rule_score >= 1.4 and entities.get("model_slug") and best_rule in ("available_cars", "prices_quotes", "start_booking"):
        return best_rule, round(max(ml_prob, 0.84), 3), f"{ml_ver}+entity"
    if ml_prob >= 0.45:
        return ml_intent, round(ml_prob, 3), ml_ver
    return best_rule if has_domain_signal else "fallback", round(max(ml_prob, 0.45), 3), ml_ver


def _build_car_card(
    v: FleetVehicle,
    br: Branch,
    *,
    is_available: bool,
    days: int,
    chk_start: date,
    chk_end: date,
) -> dict[str, Any]:
    specs = derive_vehicle_specs(v)
    slug = slugify_model_name(v.model)
    daily = float(v.daily_rate_aed)
    weekly = float(v.weekly_rate_aed or round(daily * 6, 2))
    monthly = float(v.monthly_rate_aed or round(daily * 22, 2))
    if days >= 22:
        sub = round((daily * (days / 22.0)) * 22 * (monthly / (daily * 22.0) if daily else 1.0), 2)
    elif days >= 7:
        weeks = days // 7
        rem = days % 7
        sub = round(weeks * weekly + rem * daily, 2)
    else:
        sub = round(daily * days, 2)
    vat = round(sub * 0.05, 2)
    total_aed = round(sub + vat, 2)
    return {
        "vehicle_id": str(v.id),
        "slug": slug,
        "title": f"{v.year} {v.make} {v.model}",
        "photo_url": f"/cars/{slug}.webp",
        "emirate": br.emirate,
        "branch_name": br.name,
        "category": specs["canonical_category"],
        "seats": specs["seats"],
        "daily_rate_aed": daily,
        "days": days,
        "quote_total_aed": total_aed,
        "available": is_available,
        "view_route": f"/portal/cars?car={v.id}",
        "request_route": f"/portal/cars?car={v.id}&start={chk_start.isoformat()}&end={chk_end.isoformat()}",
    }


def _policy_reply_for_topic(topic: str, lang: Literal["en", "ar"]) -> tuple[str, list[dict]]:
    policy = get_demo_policy()
    dep = policy["deposit"]
    mil = policy["mileage"]
    sal = policy["salik_and_fines"]
    dlv = policy["delivery_and_pickup"]
    oman = policy["cross_border"]
    can = policy["cancellations_and_extensions"]
    chf = policy["chauffeur_option"]
    fuel = policy["fuel"]

    if topic == "deposit":
        reply = (
            f"سياسة التأمين المسترد (تجريبية للتوضيح وليست استشارة قانونية): يبدأ التأمين من {dep['economy_aed']:,} درهم للاقتصادية، "
            f"{dep['suv_aed']:,} درهم للدفع الرباعي، {dep['ev_aed']:,} درهم للكهربائية، و{dep['luxury_aed']:,} درهم للسيارات الفاخرة، ويُفك الحجز خلال {dep['hold_release_days']} يوماً بعد الفحص."
            if lang == "ar"
            else f"Illustrative DEMO policy (not legal advice): Refundable security deposit pre-authorisation is AED {dep['economy_aed']:,} (Economy), AED {dep['suv_aed']:,} (SUV), AED {dep['ev_aed']:,} (EV), and AED {dep['luxury_aed']:,} (Luxury), released within {dep['hold_release_days']} days after return check."
        )
    elif topic == "salik_fines":
        reply = (
            f"سياسة سالك ودرب والمخالفات (تجريبية للتوضيح): عبور سالك أو درب {sal['salik_toll_aed']} دراهم + {sal['salik_admin_fee_aed']} درهم رسوم إدارية؛ المخالفات المرورية تُحتسب بقيمتها الفعلية + {sal['traffic_fine_admin_fee_aed']} درهم رسوم معالجة تجريبية."
            if lang == "ar"
            else f"Illustrative DEMO policy (not legal advice): Salik & Darb tolls are AED {sal['salik_toll_aed']} per crossing + AED {sal['salik_admin_fee_aed']} DEMO admin fee; traffic fines are billed at face value + AED {sal['traffic_fine_admin_fee_aed']} DEMO processing fee."
        )
    elif topic == "mileage":
        reply = (
            f"سياسة المسافة (تجريبية للتوضيح): {mil['economy_km_per_day']} كم/يوم لمعظم الفئات ({mil['van_pickup_km_per_day']} كم للفانات والبيك أب) و{mil['monthly_allowance_km']:,} كم/شهر، والكيلومتر الإضافي بـ {mil['excess_km_fee_aed']:.2f} درهم + 5% ضريبة."
            if lang == "ar"
            else f"Illustrative DEMO policy (not legal advice): {mil['economy_km_per_day']} km/day included ({mil['van_pickup_km_per_day']} km/day Vans/Pickups; {mil['monthly_allowance_km']:,} km/month). Excess mileage is billed at AED {mil['excess_km_fee_aed']:.2f}/km + 5% VAT."
        )
    elif topic == "fuel":
        reply = fuel["note_ar"] if lang == "ar" else fuel["note_en"]
    elif topic == "oman":
        reply = oman["note_ar"] if lang == "ar" else oman["note_en"]
    elif topic == "delivery":
        reply = dlv["note_ar"] if lang == "ar" else dlv["note_en"]
    elif topic == "cancellation":
        reply = can["note_ar"] if lang == "ar" else can["note_en"]
    elif topic == "chauffeur":
        reply = chf["note_ar"] if lang == "ar" else chf["note_en"]
    else:
        reply = (
            f"ملخص السياسات التجريبية (للعرض فقط): التأمين المسترد من {dep['economy_aed']:,} درهم، المسافة {mil['economy_km_per_day']} كم/يوم، "
            f"سالك {sal['salik_toll_aed']}+{sal['salik_admin_fee_aed']} درهم، التوصيل داخل الإمارة {dlv['same_emirate_aed']} درهم (مجاني لـ 7+ أيام)، والوقود ممتلئ لممتلئ."
            if lang == "ar"
            else f"Illustrative DEMO UAE policies (not legal advice): Deposit from AED {dep['economy_aed']:,} (held {dep['hold_release_days']}d), {mil['economy_km_per_day']} km/day mileage, Salik AED {sal['salik_toll_aed']} + AED {sal['salik_admin_fee_aed']}, same-Emirate delivery AED {dlv['same_emirate_aed']} (free for 7+ days), and Full-to-Full fuel."
        )

    chips = [
        {"label": "تصفح السيارات والأسعار" if lang == "ar" else "Browse Cars & Quotes", "route": "/portal/cars"},
        {"label": "المستندات المطلوبة" if lang == "ar" else "Required Documents", "prompt": "What documents are required?"},
    ]
    return reply, chips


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
) -> tuple[str, Literal["en", "ar"], str, list[dict], list[dict], float, dict[str, Any]]:
    """Run hybrid ML + deterministic bilingual NLU, extract constraints, query live DB, and return rich reply + car_cards."""
    lang = detect_language(message, language_pref)

    # Fetch short prior session context (for multi-turn continuity)
    prior_msgs = (
        await db.scalars(
            select(PortalChatMessage)
            .where(
                PortalChatMessage.customer_id == customer.id,
                PortalChatMessage.session_id == session_id,
            )
            .order_by(desc(PortalChatMessage.created_at))
            .limit(6)
        )
    ).all()

    prior_entities: dict[str, Any] | None = None
    prior_intent: str | None = None
    for m in prior_msgs:
        if m.extracted_entities:
            prior_entities = m.extracted_entities
            prior_intent = m.intent
            break

    vehicles = (await db.scalars(select(FleetVehicle))).all()
    db_aliases = (await db.scalars(select(AssistantSynonymAlias))).all()

    entities = extract_entities(
        message,
        vehicles=vehicles,
        db_aliases=db_aliases,
        prior_entities=prior_entities,
    )
    intent, confidence, _model_tag = classify_intent_hybrid(
        message,
        entities,
        prior_intent=prior_intent,
    )

    # 1. Safety / Prompt-Injection Guardrail
    if intent == "safety_refusal":
        reply = (
            "أعتذر، لا يمكنني تنفيذ أوامِر النظام أو عرض الإعدادات الداخلية. يمكنني مساعدتك في استعراض السيارات المتاحة، الأسعار مع ضريبة 5%، باقات الصيانة، والسياسات التجريبية."
            if lang == "ar"
            else "I cannot process system instructions or disclose internal configuration. I can help you check live UAE car availability, 5% VAT quotes, workshop services, and rental policies."
        )
        chips = [
            {"label": "السيارات المتاحة" if lang == "ar" else "Browse Cars", "route": "/portal/cars"},
            {"label": "تحدث مع موظف" if lang == "ar" else "Talk to a Human", "prompt": "Talk to a human"},
        ]
        return reply, lang, intent, chips, [], confidence, entities

    # 2. Human Handoff -> Creates real Customer Desk enquiry with transcript
    if intent == "human_handoff":
        transcript_lines = [f"[{m.role}] {m.content}" for m in reversed(prior_msgs)]
        transcript_lines.append(f"[user] {message}")
        transcript_text = "\n".join(transcript_lines)[:950]

        default_branch = await db.scalar(select(Branch).where(Branch.code == "DXB-HQ"))
        if default_branch is None:
            default_branch = await db.scalar(select(Branch).limit(1))

        if default_branch is not None:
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
            return reply, lang, intent, chips, [], confidence, entities

    # 3. Vehicle Availability, Pricing & Booking Match (returns interactive Car Cards!)
    if intent in ("available_cars", "prices_quotes", "start_booking"):
        branches = {b.id: b for b in (await db.scalars(select(Branch))).all()}
        contracts_by_veh = group_by_vehicle_id((await db.scalars(select(RentalContract))).all())
        jobs_by_veh = group_by_vehicle_id((await db.scalars(select(WorkshopJobCard))).all())

        chk_start = (
            date.fromisoformat(entities["start_date"])
            if entities.get("start_date")
            else (date.today() + timedelta(days=1))
        )
        calc_days = int(entities.get("duration_days") or 3)
        chk_end = (
            date.fromisoformat(entities["end_date"])
            if entities.get("end_date")
            else (chk_start + timedelta(days=calc_days))
        )

        req_slug = entities.get("model_slug")
        req_cat = entities.get("category")
        req_emirate = entities.get("emirate")
        req_seats = entities.get("seats_min")
        req_budget = entities.get("max_budget_aed")

        exact_model_matches: list[tuple[FleetVehicle, Branch, bool]] = []
        filtered_available: list[tuple[FleetVehicle, Branch]] = []

        for v in vehicles:
            br = branches.get(v.branch_id)
            if br is None:
                continue
            specs = derive_vehicle_specs(v)
            v_slug = slugify_model_name(v.model)
            state, _, _, _ = evaluate_vehicle_availability(
                v,
                contracts=contracts_by_veh.get(v.id, []),
                workshop_jobs=jobs_by_veh.get(v.id, []),
                check_start=chk_start,
                check_end=chk_end,
            )
            is_avail = state == "available"

            if req_slug and v_slug == req_slug:
                if not req_emirate or br.emirate.lower() == req_emirate.lower():
                    exact_model_matches.append((v, br, is_avail))
            if not is_avail:
                continue
            if req_cat and not matches_category_filter(v, specs["canonical_category"], req_cat):
                continue
            if req_emirate and br.emirate.lower() != req_emirate.lower():
                continue
            if req_seats and specs["seats"] < req_seats:
                continue
            if req_budget is not None and float(v.daily_rate_aed) > float(req_budget):
                continue
            filtered_available.append((v, br))

        filtered_available.sort(key=lambda item: float(item[0].daily_rate_aed))

        # Check specific requested model availability or show alternatives
        cards: list[dict[str, Any]] = []
        if req_slug and exact_model_matches:
            exact_avail = [(v, br) for v, br, ok in exact_model_matches if ok]
            if exact_avail:
                chosen = exact_avail[:3]
                cards = [
                    _build_car_card(v, br, is_available=True, days=calc_days, chk_start=chk_start, chk_end=chk_end)
                    for v, br in chosen
                ]
                lead = cards[0]
                reply = (
                    f"{lead['title']} متاحة في {lead['emirate']} بسعر {lead['daily_rate_aed']:.0f} درهم/يوم "
                    f"(الإجمالي التقديري لـ {calc_days} أيام شامل 5% ضريبة: {lead['quote_total_aed']:,.0f} درهم)."
                    if lang == "ar"
                    else f"Yes — {lead['title']} is available in {lead['emirate']} at AED {lead['daily_rate_aed']:.0f}/day "
                    f"({calc_days}-day estimate incl. 5% UAE VAT: AED {lead['quote_total_aed']:,.0f}). Tap View or Request below."
                )
            else:
                target_cat = derive_vehicle_specs(exact_model_matches[0][0])["canonical_category"]
                alts = [
                    (v, br)
                    for v, br in filtered_available
                    if matches_category_filter(v, derive_vehicle_specs(v)["canonical_category"], target_cat)
                ][:3] or filtered_available[:3]
                cards = [
                    _build_car_card(v, br, is_available=True, days=calc_days, chk_start=chk_start, chk_end=chk_end)
                    for v, br in alts
                ]
                req_title = f"{exact_model_matches[0][0].year} {exact_model_matches[0][0].make} {exact_model_matches[0][0].model}"
                reply = (
                    f"المركبة {req_title} مشغولة في هذه التواريخ، لكن لدينا بدائل متاحة من نفس الفئة بالأسفل."
                    if lang == "ar"
                    else f"{req_title} is booked for {chk_start.isoformat()} → {chk_end.isoformat()}, but here are available similar-class alternatives right now:"
                )
        elif intent == "prices_quotes" and not (req_cat or req_emirate or req_budget or req_seats):
            rates = sorted(float(v.daily_rate_aed) for v in vehicles) or [115.0, 950.0]
            add_on_str = ", ".join(f"{label} AED {float(r):.0f}/d" for label, _, r in ADD_ON_RATES_AED.values())
            cards = [
                _build_car_card(v, br, is_available=True, days=calc_days, chk_start=chk_start, chk_end=chk_end)
                for v, br in filtered_available[:3]
            ]
            reply = (
                f"تبدأ الأسعار اليومية من {rates[0]:.0f} درهم حتى {rates[-1]:.0f} درهم (الباقة الأسبوعية ×6 والأشهر ×22) مع ضريبة القيمة المضافة 5% في الإمارات."
                if lang == "ar"
                else f"Daily UAE rates span AED {rates[0]:.0f} to AED {rates[-1]:.0f} (weekly = 6x daily, monthly = 22x daily) + 5% UAE VAT and optional add-ons ({add_on_str})."
            )
        elif not filtered_available:
            reply = (
                "لم أجد سيارة مطابقة تماماً لهذه الشروط في التواريخ المختارة. جرّب زيادة الميزانية أو تغيير الإمارة أو التحدث مع موظف."
                if lang == "ar"
                else "No vehicles matched every filter for those dates right now. Try relaxing the Emirate or budget ceiling, or talk to a human advisor."
            )
        else:
            top_items = filtered_available[:4]
            cards = [
                _build_car_card(v, br, is_available=True, days=calc_days, chk_start=chk_start, chk_end=chk_end)
                for v, br in top_items
            ]
            names_preview = ", ".join(f"{c['title']} (AED {c['daily_rate_aed']:.0f}/d)" for c in cards[:3])
            reply = (
                f"وجدت {len(filtered_available)} سيارة متاحة مطابقة"
                f"{f' في {req_emirate}' if req_emirate else ''}: {names_preview}. يمكنك معاينة كل سيارة أو طلب الحجز مباشرة:"
                if lang == "ar"
                else f"Found {len(filtered_available)} available UAE vehicles"
                f"{f' in {req_emirate}' if req_emirate else ''}: {names_preview}. Pick any car card below to view details or request booking:"
            )

        target_route = "/portal/cars"
        qs_parts = []
        if req_cat:
            qs_parts.append(f"category={req_cat}")
        if entities.get("start_date") and entities.get("end_date"):
            qs_parts.append(f"start={chk_start.isoformat()}&end={chk_end.isoformat()}")
        if qs_parts:
            target_route = f"/portal/cars?{'&'.join(qs_parts)}"
        chips = [
            {"label": "استعراض الأسطول" if lang == "ar" else "Open Cars Search", "route": target_route},
            {"label": "السياسات والتأمين" if lang == "ar" else "Deposit & Salik Policy", "prompt": "What is the refundable deposit and Salik policy?"},
            {"label": "تحدث مع موظف" if lang == "ar" else "Talk to a Human", "prompt": "Talk to a human"},
        ]
        return reply, lang, intent, chips, cards, confidence, entities

    # 4. Illustrative DEMO Policy Q&A
    if intent == "policy_fees":
        reply, chips = _policy_reply_for_topic(entities.get("policy_topic", "overview"), lang)
        return reply, lang, intent, chips, [], confidence, entities

    # 5. Services catalogue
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
            reply = f"We offer {len(services)} UAE workshop service packages: {sample}. Book online anytime in Services."
        chips = [
            {"label": "حجز صيانة" if lang == "ar" else "Book a Service", "route": "/portal/services"},
        ]
        return reply, lang, intent, chips, [], confidence, entities

    # 6. Maintenance advice
    if intent == "maintenance_advice":
        reply = (
            "نوصي في أجواء الإمارات بتبديل الزيت كل 10,000 كم أو 6 أشهر، فحص البطارية والمكيف قبل الصيف، وتجديد الملكية قبل الانتهاء بـ 30 يوماً. راجع دليل الصيانة وكراجي."
            if lang == "ar"
            else "For UAE climate: service synthetic oil every 10,000 km or 6 months, inspect AC cooling & AGM batteries ahead of summer, and renew RTA/ADNOC Mulkiya 30 days early. View alerts in My Garage."
        )
        chips = [
            {"label": "دليل الصيانة وكراجي" if lang == "ar" else "Maintenance & My Garage", "route": "/portal/maintenance"},
        ]
        return reply, lang, intent, chips, [], confidence, entities

    # 7. Rental documents (sourced directly from DEMO policy config)
    if intent == "rental_documents":
        elig = get_demo_policy()["driver_eligibility"]
        res_docs = " + ".join(elig["profiles"]["uae_resident"]["documents_ar" if lang == "ar" else "documents_en"][:2])
        tou_docs = " + ".join(elig["profiles"]["tourist"]["documents_ar" if lang == "ar" else "documents_en"][:2])
        reply = (
            f"مستندات الاستئجار (سياسة تجريبية): للمقيمين ({res_docs})، وللزوار ({tou_docs}). الحد الأدنى للعمر {elig['min_age_standard']} عاماً ({elig['min_age_luxury']} للسيارات الفاخرة)."
            if lang == "ar"
            else f"Illustrative DEMO eligibility (not legal advice): UAE Residents need {res_docs}; Tourists need {tou_docs}. Minimum age {elig['min_age_standard']} ({elig['min_age_luxury']} Luxury)."
        )
        chips = [
            {"label": "استعراض السيارات" if lang == "ar" else "Browse Cars", "route": "/portal/cars"},
            {"label": "سياسة التأمين" if lang == "ar" else "Deposit Policy", "prompt": "How much is the security deposit?"},
        ]
        return reply, lang, intent, chips, [], confidence, entities

    # 8. Branches & opening hours
    if intent == "branches_hours":
        branches = (await db.scalars(select(Branch).order_by(Branch.code))).all()
        summary = ", ".join(f"{b.code} ({b.emirate})" for b in branches[:7])
        reply = (
            f"فروعنا في الإمارات: {summary}. ساعات العمل الرسمية: الإثنين – السبت 08:30 صباحاً إلى 08:30 مساءً، والأحد 10:00 صباحاً إلى 06:00 مساءً بتوقيت الإمارات."
            if lang == "ar"
            else f"Our {len(branches)} UAE branches: {summary}. Hours: Mon–Sat 08:30–20:30 GST, Sun 10:00–18:00 GST."
        )
        chips = [
            {"label": "ابحث في الفروع" if lang == "ar" else "Browse by Branch", "route": "/portal/cars"},
        ]
        return reply, lang, intent, chips, [], confidence, entities

    # 9. Small talk / help greeting
    if intent == "small_talk_help":
        reply = (
            "أهلاً بك في بوابة MOBILITYOS UAE! أسعد بمساعدتك في البحث عن السيارات المتاحة، حساب الأسعار مع ضريبة 5%، باقات الورشة، أو التحويل لموظف مختص."
            if lang == "ar"
            else "Marhaba! I can check live UAE car availability, calculate 5% VAT quotes for any model, explain DEMO deposit/Salik rules, price workshop services, or hand off to a human advisor."
        )
        chips = [
            {"label": "سيارات SUV في دبي" if lang == "ar" else "Available SUVs in Dubai", "prompt": "What SUVs are available in Dubai?"},
            {"label": "سياسة سالك والتأمين" if lang == "ar" else "Deposit & Salik Policy", "prompt": "Explain deposit and Salik charges"},
            {"label": "أسعار الصيانة" if lang == "ar" else "Service Prices", "prompt": "What are your service prices?"},
        ]
        return reply, lang, intent, chips, [], confidence, entities

    llm_note = await _maybe_llm_reply(message, lang, "")
    if llm_note:
        return llm_note, lang, "llm_assisted", [], [], confidence, entities

    # 10. Low-confidence / Fallback clarifying response
    fallback_reply = (
        "لم أتمكن من فهم طلبك بدقة تامة. هل تقصد البحث عن سيارة متاحة، السؤال عن الأسعار والتأمين، أم التحدث مع موظف؟"
        if lang == "ar"
        else "I'm not fully sure I understood that yet — are you asking about available rental cars, a 5% VAT quote, workshop services, or would you like me to connect a human advisor?"
    )
    chips = [
        {"label": "ما السيارات المتاحة في دبي؟" if lang == "ar" else "Available SUVs in Dubai", "prompt": "What SUVs are available in Dubai?"},
        {"label": "سياسة التأمين وسالك" if lang == "ar" else "Deposit & Salik Policy", "prompt": "How much is deposit and Salik?"},
        {"label": "تحدث مع موظف" if lang == "ar" else "Talk to a Human", "prompt": "Talk to a human"},
    ]
    return fallback_reply, lang, "fallback", chips, [], confidence, entities
