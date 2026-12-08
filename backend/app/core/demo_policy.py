"""Single authoritative illustrative DEMO policy config for MOBILITYOS UAE.

IMPORTANT DISCLAIMER:
Every figure, threshold, fee, deposit tier, age rule, and document requirement here
is an illustrative DEMO configuration created for software showcase purposes only.
It does NOT constitute UAE legal, insurance, tax, or RTA/ADNOC/ITC regulatory advice.
"""

from typing import Any

DEMO_UAE_POLICY: dict[str, Any] = {
    "policy_version": "r2.5-demo",
    "is_demo": True,
    "disclaimer_en": (
        "Illustrative DEMO rental & service policies for portfolio demonstration only — "
        "not legal, regulatory, insurance, or tax advice."
    ),
    "disclaimer_ar": (
        "سياسات تأجير وخدمة تجريبية توضيحية لأغراض العرض فقط — لا تُعد استشارة قانونية أو تنظيمية أو تأمينية."
    ),
    "currency": "AED",
    "vat_rate_pct": 5.0,
    "deposit": {
        "economy_aed": 1500,
        "suv_aed": 2500,
        "luxury_aed": 3500,
        "ev_aed": 3000,
        "van_pickup_aed": 2000,
        "hold_release_days": 14,
        "payment_methods_en": ["Credit Card Pre-Authorisation (Demo)", "Apple Pay / Visa / Mastercard (Demo)"],
        "payment_methods_ar": ["تفويض مسبق عبر البطاقة الائتمانية (تجريبي)", "بطاقات فيزا / ماستركارد / Apple Pay (تجريبي)"],
        "note_en": "Refundable security pre-authorisation (DEMO rule) released within 14 days after return verification.",
        "note_ar": "مبلغ تأمين مسترد (سياسة تجريبية) يُفك حجزه خلال 14 يوماً بعد التحقق من الإرجاع والسلامة.",
    },
    "mileage": {
        "economy_km_per_day": 250,
        "suv_km_per_day": 250,
        "luxury_km_per_day": 250,
        "van_pickup_km_per_day": 300,
        "monthly_allowance_km": 4500,
        "excess_km_fee_aed": 1.5,
        "note_en": "250 km/day (300 km/day commercial/vans) included; DEMO excess mileage billed at AED 1.50/km + 5% VAT.",
        "note_ar": "يشمل الإيجار 250 كم يومياً (300 كم للفانات)؛ تُحتسب المسافة الإضافية بسعر تجريبي 1.50 درهم/كم + 5% ضريبة.",
    },
    "fuel": {
        "rule_code": "full_to_full",
        "refuel_admin_fee_aed": 50,
        "note_en": "Full-to-Full DEMO policy: return with handover fuel/charge level, else ADNOC/ENOC pump rate + AED 50 DEMO handling fee.",
        "note_ar": "سياسة الوقود ممتلئ لممتلئ (تجريبية): إعادة السيارة بنفس مستوى الاستلام، وإلا يُضاف سعر المحطة + 50 درهم رسوم تعبئة.",
    },
    "salik_and_fines": {
        "salik_toll_aed": 4,
        "salik_admin_fee_aed": 1,
        "darb_toll_aed": 4,
        "traffic_fine_admin_fee_aed": 50,
        "note_en": "DEMO toll & fine recovery: Salik/Darb AED 4 per crossing + AED 1 DEMO admin fee; traffic fines face value + AED 50 DEMO processing.",
        "note_ar": "استرداد سالك ودرب (تجريبي): 4 دراهم للعبور + 1 درهم رسوم إدارية؛ المخالفات بقيمتها + 50 درهم رسوم معالجة تجريبية.",
    },
    "delivery_and_pickup": {
        "same_emirate_aed": 75,
        "inter_emirate_aed": 180,
        "airport_meet_greet_aed": 120,
        "free_delivery_min_days": 7,
        "note_en": "DEMO doorstep delivery: AED 75 same Emirate (free on 7+ day bookings), AED 180 inter-Emirate, AED 120 DXB/AUH airport meet & greet.",
        "note_ar": "التوصيل التجريبي: 75 درهم داخل الإمارة (مجاني للحجوزات 7 أيام فأكثر)، 180 درهم بين الإمارات، 120 درهم استقبال المطار.",
    },
    "driver_eligibility": {
        "min_age_standard": 21,
        "min_age_luxury": 25,
        "min_licence_tenure_months": 6,
        "profiles": {
            "uae_resident": {
                "title_en": "UAE Resident",
                "title_ar": "مقيم في الإمارات",
                "documents_en": [
                    "Valid Emirates ID (original + digital UAE PASS)",
                    "Valid UAE Driving Licence (held >= 6 months, DEMO rule)",
                    "Refundable deposit card pre-authorisation",
                ],
                "documents_ar": [
                    "هوية إماراتية سارية (أصلية أو عبر الهوية الرقمية)",
                    "رخصة قيادة إماراتية سارية (صادرة منذ 6 أشهر على الأقل - سياسة تجريبية)",
                    "بطاقة ائتمانية للتأمين المسترد",
                ],
            },
            "tourist": {
                "title_en": "International Tourist / Visitor",
                "title_ar": "سائح / زائر دولي",
                "documents_en": [
                    "Passport with valid UAE entry stamp or visit visa",
                    "Home-country driving licence + International Driving Permit (IDP) if outside exempted countries",
                    "Refundable security deposit card (DEMO rule)",
                ],
                "documents_ar": [
                    "جواز سفر مع ختم دخول أو تأشيرة زيارة سارية للإمارات",
                    "رخصة القيادة الوطنية + رخصة قيادة دولية (IDP) للدول غير المعفاة",
                    "بطاقة ائتمانية لمبلغ التأمين المسترد (سياسة تجريبية)",
                ],
            },
            "gcc_citizen": {
                "title_en": "GCC National",
                "title_ar": "مواطن دول مجلس التعاون الخليجي",
                "documents_en": [
                    "Valid GCC National ID or Passport",
                    "Valid GCC Driving Licence (accepted across all UAE Emirates under DEMO policy)",
                    "Refundable deposit card pre-authorisation",
                ],
                "documents_ar": [
                    "بطاقة الهوية الخليجية أو جواز السفر ساري المفعول",
                    "رخصة قيادة خليجية سارية المفعول (سياسة تجريبية)",
                    "تفويض التأمين المسترد بالبطاقة",
                ],
            },
        },
    },
    "cross_border": {
        "oman_eligible_categories": ["suv", "sedan", "luxury"],
        "oman_orange_card_fee_aed": 350,
        "oman_min_days": 3,
        "note_en": "DEMO cross-border NOC & Oman Orange Card available for 3+ day SUV/Sedan/Luxury bookings (AED 350 flat DEMO insurance add-on).",
        "note_ar": "تصريح عبور إلى عُمان وبطاقة التأمين البرتقالية (سياسة تجريبية) لحجوزات 3+ أيام مقابل 350 درهم.",
    },
    "cancellations_and_extensions": {
        "free_cancellation_hours": 24,
        "late_extension_grace_hours": 2,
        "note_en": "Free DEMO cancellation up to 24h before pickup; extension requests must be submitted 12h ahead via Customer Portal.",
        "note_ar": "إلغاء تجريبي مجاني قبل الاستلام بـ 24 ساعة؛ وطلبات التمديد قبل الانتهاء بـ 12 ساعة عبر بوابة العملاء.",
    },
    "chauffeur_option": {
        "daily_rate_aed": 450,
        "hours_per_day": 10,
        "note_en": "Optional RTA-trained DEMO chauffeur available for Luxury/VIP fleet at AED 450 per 10-hour day.",
        "note_ar": "خيار سائق خاص محترف لسيارات كبار الشخصيات بتكلفة تجريبية 450 درهم لمدة 10 ساعات يومياً.",
    },
}


def get_demo_policy() -> dict[str, Any]:
    """Return a clean copy of the single configurable UAE DEMO policy dictionary."""
    return DEMO_UAE_POLICY
