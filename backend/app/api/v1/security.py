import base64
import hashlib
import hmac
import os
import struct
import time
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.security import hash_password
from app.core.tenancy import (
    TenantContext,
    apply_audit_scope,
    get_scoped_company_user_ids,
    get_tenant_context,
    require_permission,
)
from app.db.session import get_db
from app.models.audit import AuditLog
from app.models.identity import RefreshToken
from app.models.platform_r16 import UserSecuritySetting
from app.services.audit_service import record_audit_event

router = APIRouter(prefix="/security", tags=["Security & MFA Hardening"])


def generate_totp_code(secret_b32: str, for_time: int | None = None, step: int = 30) -> str:
    """RFC 6238 TOTP generator using HMAC-SHA1."""
    padded = secret_b32.upper() + "=" * ((8 - len(secret_b32) % 8) % 8)
    key = base64.b32decode(padded)
    counter = int((for_time if for_time is not None else time.time()) // step)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF) % 1_000_000
    return f"{code_int:06d}"


def verify_totp_code(secret_b32: str, code: str) -> bool:
    now = int(time.time())
    return any(
        hmac.compare_digest(generate_totp_code(secret_b32, for_time=now + offset), code.strip())
        for offset in (-30, 0, 30)
    )


class MfaVerifyRequest(BaseModel):
    code: str = Field(min_length=6, max_length=8)


@router.get("/mfa/status", summary="Check current user's MFA enrollment posture")
async def mfa_status(
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> dict:
    sec = await db.scalar(select(UserSecuritySetting).where(UserSecuritySetting.user_id == ctx.user.id))
    return {
        "user_email": ctx.user.email,
        "mfa_enabled": bool(sec and sec.mfa_enabled),
        "mfa_method": sec.mfa_method if sec else "totp",
        "last_verified_at": sec.last_verified_at.isoformat() if sec and sec.last_verified_at else None,
    }


@router.post("/mfa/enroll", summary="Provision RFC 6238 TOTP MFA secret and recovery codes")
async def enroll_mfa(
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> dict:
    secret_b32 = base64.b32encode(os.urandom(20)).decode("ascii").rstrip("=")
    recovery_plain = [f"REC-{os.urandom(3).hex().upper()}" for _ in range(4)]
    recovery_hashes = [hash_password(code) for code in recovery_plain]

    sec = await db.scalar(select(UserSecuritySetting).where(UserSecuritySetting.user_id == ctx.user.id))
    if sec is None:
        sec = UserSecuritySetting(
            user_id=ctx.user.id,
            mfa_enabled=False,
            mfa_method="totp",
            totp_secret=secret_b32,
            recovery_codes_hashes=recovery_hashes,
        )
        db.add(sec)
    else:
        sec.totp_secret = secret_b32
        sec.recovery_codes_hashes = recovery_hashes
        sec.mfa_enabled = False

    await record_audit_event(
        db,
        action="security:mfa_enrollment_initiated",
        resource_type="user_security_setting",
        resource_id=ctx.user.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
    )
    await db.commit()

    provisioning_uri = f"otpauth://totp/MOBILITYOS-UAE:{ctx.user.email}?secret={secret_b32}&issuer=MOBILITYOS%20UAE"
    return {
        "secret": secret_b32,
        "provisioning_uri": provisioning_uri,
        "recovery_codes": recovery_plain,
        "mfa_enabled": False,
    }


@router.post("/mfa/verify", summary="Verify TOTP code to activate MFA")
async def verify_mfa(
    payload: MfaVerifyRequest,
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> dict:
    sec = await db.scalar(select(UserSecuritySetting).where(UserSecuritySetting.user_id == ctx.user.id))
    if sec is None or not sec.totp_secret:
        raise AppError(code="MFA_NOT_ENROLLED", message="Initiate MFA enrollment first.", status_code=400)

    if not verify_totp_code(sec.totp_secret, payload.code):
        raise AppError(code="INVALID_TOTP_CODE", message="Invalid 6-digit authenticator code.", status_code=400)

    sec.mfa_enabled = True
    sec.last_verified_at = datetime.now(UTC)
    await record_audit_event(
        db,
        action="security:mfa_enabled",
        resource_type="user_security_setting",
        resource_id=ctx.user.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
    )
    await db.commit()
    return {"mfa_enabled": True, "last_verified_at": sec.last_verified_at.isoformat()}


@router.get("/sessions", summary="List active refresh-token sessions for current user")
async def list_sessions(
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.scalars(
            select(RefreshToken)
            .where(RefreshToken.user_id == ctx.user.id)
            .order_by(desc(RefreshToken.created_at))
            .limit(15)
        )
    ).all()
    now = datetime.now(UTC)
    return [
        {
            "id": str(r.id),
            "token_jti": r.token_jti,
            "created_at": r.created_at.isoformat(),
            "expires_at": r.expires_at.isoformat(),
            "revoked_at": r.revoked_at.isoformat() if r.revoked_at else None,
            "is_active": r.revoked_at is None and r.expires_at > now,
        }
        for r in rows
    ]


@router.post("/sessions/{session_id}/revoke", summary="Revoke a user session token")
async def revoke_session(
    session_id: UUID,
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> dict:
    tok = await db.scalar(
        select(RefreshToken).where(RefreshToken.id == session_id, RefreshToken.user_id == ctx.user.id)
    )
    if tok is None:
        raise AppError(code="SESSION_NOT_FOUND", message="Session not found.", status_code=status.HTTP_404_NOT_FOUND)
    tok.revoked_at = datetime.now(UTC)
    await record_audit_event(
        db,
        action="security:session_revoked",
        resource_type="refresh_token",
        resource_id=tok.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
    )
    await db.commit()
    return {"id": str(tok.id), "revoked": True}


@router.get("/posture", summary="Company-scoped security posture & threat monitoring summary")
async def security_posture(
    ctx: TenantContext = Depends(require_permission("audit:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    since_24h = datetime.now(UTC) - timedelta(hours=24)
    failed_logins = (
        await db.scalar(
            apply_audit_scope(
                select(func.count())
                .select_from(AuditLog)
                .where(AuditLog.action == "auth:login_failed", AuditLog.created_at >= since_24h),
                ctx,
            )
        )
        or 0
    )
    denied_events = (
        await db.scalar(
            apply_audit_scope(
                select(func.count())
                .select_from(AuditLog)
                .where(AuditLog.status == "denied", AuditLog.created_at >= since_24h),
                ctx,
            )
        )
        or 0
    )
    scoped_user_ids = await get_scoped_company_user_ids(db, ctx)
    mfa_enrolled = (
        await db.scalar(
            select(func.count(func.distinct(UserSecuritySetting.user_id)))
            .select_from(UserSecuritySetting)
            .where(
                UserSecuritySetting.mfa_enabled.is_(True),
                UserSecuritySetting.user_id.in_(scoped_user_ids),
            )
        )
        or 0
        if scoped_user_ids
        else 0
    )
    return {
        "company_code": ctx.company.code,
        "failed_logins_24h": failed_logins,
        "denied_access_24h": denied_events,
        "mfa_enrolled_users_group": mfa_enrolled,
        "rate_limiting_active": True,
        "tenant_isolation_mode": "strict_server_side_rbac",
    }
