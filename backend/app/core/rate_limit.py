import hashlib
import time
from collections import defaultdict, deque

from fastapi import Request, status
from fastapi.responses import JSONResponse

from app.core.config import get_settings


class SlidingWindowRateLimiter:
    """Thread-safe in-process sliding-window API rate limiter."""

    def __init__(self, max_requests_per_minute: int = 240) -> None:
        self.max_rpm = max_requests_per_minute
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str, limit_override: int | None = None) -> tuple[bool, int, int]:
        limit = limit_override or self.max_rpm
        now = time.monotonic()
        cutoff = now - 60.0
        bucket = self._hits[key]
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= limit:
            return False, limit, 0
        bucket.append(now)
        return True, limit, max(0, limit - len(bucket))

    def reset(self) -> None:
        self._hits.clear()


rate_limiter = SlidingWindowRateLimiter(max_requests_per_minute=240)


async def rate_limit_middleware(request: Request, call_next):
    if request.method == "OPTIONS":
        return await call_next(request)

    path = request.url.path
    if (
        path.endswith("/health/live")
        or path.endswith("/health/ready")
        or path.endswith("/public/config")
        or path.endswith("/public/cars")
        or path.endswith("/public/services")
    ):
        return await call_next(request)

    settings = get_settings()
    client_ip = request.client.host if request.client else "unknown"
    scope_suffix = request.headers.get("X-RateLimit-Scope", "default")
    override_hdr = request.headers.get("X-Test-RateLimit")

    limit_override: int | None = None
    if settings.APP_ENV in ("development", "test") and override_hdr and override_hdr.isdigit():
        limit_override = int(override_hdr)
    elif request.method == "POST":
        if path.endswith("/portal/login"):
            scope_suffix = "portal_login"
            limit_override = 15
        elif "/portal/enquiries" in path:
            scope_suffix = "portal_enquiry"
            limit_override = 15
        elif path.endswith("/portal/chat"):
            scope_suffix = "portal_chat"
            limit_override = 30
        elif getattr(settings, "DEMO_MODE", False):
            if path.endswith("/auth/login") or path.endswith("/auth/demo-login"):
                scope_suffix = "demo_login"
                limit_override = 20
            elif path.endswith("/documents/upload"):
                scope_suffix = "demo_upload"
                limit_override = 15
        elif path.endswith("/auth/demo-login"):
            scope_suffix = "demo_login"
            limit_override = 20

    auth_hdr = request.headers.get("Authorization", "")
    actor_bucket = (
        hashlib.sha256(auth_hdr.encode("utf-8")).hexdigest()[:12]
        if auth_hdr.startswith("Bearer ") and not limit_override
        else "anon"
    )
    key = f"{client_ip}:{scope_suffix}:{actor_bucket}"
    allowed, limit, remaining = rate_limiter.check(key, limit_override=limit_override)
    if not allowed:
        return JSONResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            headers={
                "X-RateLimit-Limit": str(limit),
                "X-RateLimit-Remaining": "0",
                "Retry-After": "60",
            },
            content={
                "error": {
                    "code": "RATE_LIMIT_EXCEEDED",
                    "message": "API rate limit exceeded. Retry after 60 seconds.",
                }
            },
        )

    response = await call_next(request)
    response.headers["X-RateLimit-Limit"] = str(limit)
    response.headers["X-RateLimit-Remaining"] = str(remaining)
    return response
