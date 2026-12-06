from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import jwt
from pwdlib import PasswordHash

from app.core.config import get_settings

password_hasher = PasswordHash.recommended()
INTERNAL_TOKEN_AUDIENCE = "mobilityos-internal"
PORTAL_TOKEN_AUDIENCE = "mobilityos-portal"


def hash_password(password: str) -> str:
    return password_hasher.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return password_hasher.verify(plain_password, hashed_password)


def create_access_token(
    *,
    user_id: UUID,
    email: str,
    active_company_id: UUID | None = None,
    expires_delta: timedelta | None = None,
) -> tuple[str, str]:
    settings = get_settings()
    now = datetime.now(UTC)
    expire = now + (expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))
    jti = str(uuid4())
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "email": email,
        "type": "access",
        "aud": INTERNAL_TOKEN_AUDIENCE,
        "jti": jti,
        "iat": now,
        "exp": expire,
    }
    if active_company_id is not None:
        payload["company_id"] = str(active_company_id)
    token = jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return token, jti


def create_portal_access_token(
    *,
    customer_id: UUID,
    email: str,
    expires_delta: timedelta | None = None,
) -> tuple[str, str]:
    settings = get_settings()
    now = datetime.now(UTC)
    expire = now + (expires_delta or timedelta(hours=12))
    jti = str(uuid4())
    payload: dict[str, Any] = {
        "sub": str(customer_id),
        "email": email,
        "type": "portal_access",
        "aud": PORTAL_TOKEN_AUDIENCE,
        "jti": jti,
        "iat": now,
        "exp": expire,
    }
    token = jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return token, jti


def create_refresh_token(*, user_id: UUID) -> tuple[str, str, datetime]:
    settings = get_settings()
    now = datetime.now(UTC)
    expire = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    jti = str(uuid4())
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "type": "refresh",
        "aud": INTERNAL_TOKEN_AUDIENCE,
        "jti": jti,
        "iat": now,
        "exp": expire,
    }
    token = jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return token, jti, expire


def decode_token(token: str, *, audience: str | None = None) -> dict[str, Any]:
    settings = get_settings()
    if audience is not None:
        return jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
            audience=audience,
        )
    return jwt.decode(
        token,
        settings.JWT_SECRET_KEY,
        algorithms=[settings.JWT_ALGORITHM],
        options={"verify_aud": False},
    )
