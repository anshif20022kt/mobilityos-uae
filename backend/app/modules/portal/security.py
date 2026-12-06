"""Security helpers, HTML sanitization, caps, and token guard exclusively for Portal Customers."""

import re
from uuid import UUID

import jwt
from fastapi import Depends, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.security import PORTAL_TOKEN_AUDIENCE, decode_token
from app.db.session import get_db
from app.models.portal import PortalCustomer

portal_bearer_scheme = HTTPBearer(auto_error=False)

_SYNTAX_EMAIL_RE = re.compile(r"^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$")
_UAE_PLATE_RE = re.compile(r"^(DXB|AUH|SHJ|AJM|UAQ|RAK|FUJ)-[A-Z0-9]{1,2}-\d{1,6}$")
_HTML_TAG_RE = re.compile(r"<[^>]*>")
_SCRIPT_CONTENT_RE = re.compile(r"(?is)<(script|style)[^>]*>.*?</\1>")

MAX_PORTAL_CUSTOMERS = 5000
MAX_OPEN_ENQUIRIES_PER_CUSTOMER = 20
MAX_ENQUIRIES_PER_IP_PER_DAY = 30
MAX_CHAT_MESSAGES_PER_SESSION = 60


def slugify_model_name(model: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", model.lower()).strip("-")


def validate_syntax_email(raw: str) -> str:
    email = raw.strip().lower()
    if not _SYNTAX_EMAIL_RE.match(email):
        raise AppError(
            code="INVALID_EMAIL_SYNTAX",
            message="Please enter a valid email address format (e.g. name@example.com).",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    return email


def validate_uae_plate(raw: str) -> str:
    plate = raw.strip().upper()
    if not _UAE_PLATE_RE.match(plate):
        raise AppError(
            code="INVALID_UAE_PLATE",
            message="UAE plate must follow EMIRATE-CODE-NUMBER format (e.g. DXB-A-48210).",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    return plate


def sanitize_plain_text(raw: str | None, *, max_len: int = 1000) -> str | None:
    if raw is None:
        return None
    cleaned = _SCRIPT_CONTENT_RE.sub("", raw)
    cleaned = _HTML_TAG_RE.sub("", cleaned)
    cleaned = cleaned.replace("\x00", "").strip()
    if len(cleaned) > max_len:
        cleaned = cleaned[:max_len]
    return cleaned


def reject_honeypot(honeypot_value: str | None) -> None:
    if honeypot_value and honeypot_value.strip():
        raise AppError(
            code="INVALID_SUBMISSION",
            message="Submission rejected by automated spam protection.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )


async def get_current_portal_customer(
    credentials: HTTPAuthorizationCredentials | None = Depends(portal_bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> PortalCustomer:
    """Authenticate strict portal JWT token; rejects internal staff JWTs completely."""
    if credentials is None or not credentials.credentials:
        raise AppError(
            code="PORTAL_AUTH_REQUIRED",
            message="Customer portal Bearer token is required.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    try:
        payload = decode_token(credentials.credentials, audience=PORTAL_TOKEN_AUDIENCE)
    except jwt.PyJWTError as exc:
        raise AppError(
            code="INVALID_PORTAL_TOKEN",
            message="Portal session token is invalid or expired.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        ) from exc

    if payload.get("type") != "portal_access" or payload.get("aud") != PORTAL_TOKEN_AUDIENCE:
        raise AppError(
            code="INVALID_PORTAL_TOKEN_TYPE",
            message="Expected a customer portal access token.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    try:
        cust_id = UUID(payload["sub"])
    except (KeyError, ValueError) as exc:
        raise AppError(
            code="INVALID_TOKEN_SUBJECT",
            message="Portal token subject is malformed.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        ) from exc

    customer = await db.scalar(select(PortalCustomer).where(PortalCustomer.id == cust_id))
    if customer is None:
        raise AppError(
            code="PORTAL_CUSTOMER_NOT_FOUND",
            message="Portal customer account not found.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    return customer
