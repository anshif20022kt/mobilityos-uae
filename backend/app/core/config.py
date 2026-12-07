from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[3]

_UNSUPPORTED_ASYNCPG_PARAMS = {"channel_binding", "gssencmode", "target_session_attrs"}
_PLACEHOLDER_SECRET_MARKERS = (
    "dev-only",
    "change-me",
    "change_me",
    "placeholder",
    "replace-with",
    "default-secret",
    "ci-only",
    "example",
)


def normalize_asyncpg_database_url(raw_url: str) -> str:
    """Convert postgres:// / postgresql:// + sslmode=require URLs (e.g. Neon) to asyncpg format."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://") :]

    parts = urlsplit(url)
    if not parts.query:
        return url

    filtered_params: list[tuple[str, str]] = []
    has_ssl = False
    for key, val in parse_qsl(parts.query, keep_blank_values=True):
        lower_key = key.lower()
        if lower_key in _UNSUPPORTED_ASYNCPG_PARAMS:
            continue
        if lower_key == "sslmode":
            if val.lower() in ("require", "verify-ca", "verify-full"):
                has_ssl = True
            elif val.lower() == "disable":
                filtered_params.append(("ssl", "disable"))
                has_ssl = True
            continue
        if lower_key == "ssl":
            has_ssl = True
        filtered_params.append((key, val))

    if has_ssl and not any(k.lower() == "ssl" for k, _ in filtered_params):
        filtered_params.append(("ssl", "require"))

    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(filtered_params), parts.fragment))


class Settings(BaseSettings):
    """Application configuration loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=(str(ROOT_DIR / ".env"), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    APP_NAME: str = "MOBILITYOS UAE"
    APP_VERSION: str = "2.1.0"
    APP_ENV: Literal["development", "demo", "test", "staging", "production"] = "development"
    DEBUG: bool = True
    DEMO_MODE: bool = False
    SEED_DEMO: bool = False
    CUSTOMER_PORTAL_ENABLED: bool = True
    DEMO_RESET_TOKEN: str | None = None
    CRON_TOKEN: str | None = None
    LATE_FEE_DAILY_MULTIPLIER: Decimal = Decimal("1.50")
    LATE_FEE_GRACE_HOURS: int = 1
    PORTAL_WHATSAPP_NUMBER: str = "971500000000"
    ASSISTANT_LLM: bool = False
    API_V1_PREFIX: str = "/api/v1"

    DATABASE_URL: str = (
        "postgresql+asyncpg://mobilityos:change_me_local_dev_only@localhost:5432/mobilityos_uae"
    )
    TEST_DATABASE_URL: str = (
        "postgresql+asyncpg://mobilityos:change_me_local_dev_only@localhost:5432/mobilityos_uae_test"
    )

    JWT_SECRET_KEY: str = Field(
        default="dev-only-replace-with-secure-256-bit-secret-key-before-deploy",
        min_length=32,
    )
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    CORS_ORIGINS: Annotated[list[str], NoDecode] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]

    DEFAULT_CURRENCY: str = "AED"
    DEFAULT_VAT_RATE: float = 5.00
    DEFAULT_TIMEZONE: str = "Asia/Dubai"

    # External Integrations (Optional / Sandbox fallback when unset)
    ODOO_URL: str | None = None
    ODOO_DB: str | None = None
    ODOO_USERNAME: str | None = None
    ODOO_API_KEY: str | None = None

    SAP_BASE_URL: str | None = None
    SAP_CLIENT_ID: str | None = None

    N8N_WEBHOOK_BASE_URL: str | None = None
    N8N_WEBHOOK_SECRET: str = "dev-n8n-hmac-secret-change-me"

    MONGODB_URL: str | None = None
    LLM_API_BASE: str | None = None
    LLM_API_KEY: str | None = None
    LLM_MODEL: str = "gpt-4o-mini"

    UPLOAD_DIR: str = "/tmp/mobilityos_uploads"

    @field_validator("DATABASE_URL", "TEST_DATABASE_URL", mode="before")
    @classmethod
    def coerce_asyncpg_url(cls, value: str) -> str:
        return normalize_asyncpg_database_url(str(value))

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: list[str] | str) -> list[str]:
        if isinstance(value, str):
            raw = value.strip()
            if raw.startswith("["):
                import json

                parsed = json.loads(raw)
                return [str(origin).strip().rstrip("/") for origin in parsed if str(origin).strip()]
            return [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
        return [str(origin).strip().rstrip("/") for origin in value if str(origin).strip()]

    @field_validator("JWT_SECRET_KEY")
    @classmethod
    def reject_default_secret_in_production(cls, value: str, info) -> str:
        env = info.data.get("APP_ENV", "development")
        lower_val = value.lower()
        if env in ("staging", "production"):
            if any(marker in lower_val for marker in _PLACEHOLDER_SECRET_MARKERS) or len(set(value)) < 8:
                raise ValueError(
                    "JWT_SECRET_KEY must be set to a strong unique secret outside development/test."
                )
        return value

    @model_validator(mode="after")
    def harden_production_defaults(self) -> "Settings":
        if self.APP_ENV == "production":
            self.DEBUG = False
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
