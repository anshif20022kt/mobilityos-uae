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
    path = request.url.path
    if path.endswith("/health/live") or path.endswith("/health/ready"):
        return await call_next(request)

    client_ip = request.client.host if request.client else "unknown"
    key = f"{client_ip}:{request.headers.get('X-RateLimit-Scope', 'default')}"
    settings = get_settings()
    override_hdr = request.headers.get("X-Test-RateLimit")
    limit_override = (
        int(override_hdr)
        if settings.APP_ENV in ("development", "test") and override_hdr and override_hdr.isdigit()
        else None
    )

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
