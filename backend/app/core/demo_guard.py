"""Safety guards applied when DEMO_MODE=true for public internet demonstrations."""

from fastapi import status

from app.core.config import get_settings
from app.core.exceptions import AppError

SEEDED_DEMO_EMAILS = frozenset(
    {
        "tariq.almaktoum@alnoor.ae",
        "nadia.hassan@alnoor.ae",
        "khalid.alnuaimi@alnoor.ae",
        "reem.almansoori@alnoor.ae",
        "omar.alketbi@alnoor.ae",
    }
)

SEEDED_COMPANY_CODES = frozenset({"ANPM", "ANFL", "ANAT"})
SEEDED_BRANCH_CODES = frozenset({"DXB-HQ", "AUH-01", "DXB-AQZ", "AUH-MSF", "AAN-01", "SHJ-IND", "AJM-01"})


def guard_demo_seeded_record(identifier: str, *, entity_label: str = "record") -> None:
    """Block deleting or deactivating seeded demo records when DEMO_MODE=true."""
    if not get_settings().DEMO_MODE:
        return
    normalized = identifier.strip()
    if (
        normalized.lower() in SEEDED_DEMO_EMAILS
        or normalized.upper() in SEEDED_COMPANY_CODES
        or normalized.upper() in SEEDED_BRANCH_CODES
    ):
        raise AppError(
            code="DEMO_MODE_PROTECTED",
            message=f"Modifying or deleting seeded {entity_label} '{identifier}' is disabled in public DEMO_MODE.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
