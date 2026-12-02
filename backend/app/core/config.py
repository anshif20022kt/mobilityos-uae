from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """Application configuration loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=(str(ROOT_DIR / ".env"), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    APP_NAME: str = "MOBILITYOS UAE"
    APP_VERSION: str = "1.8.0"
    APP_ENV: Literal["development", "demo", "test", "staging", "production"] = "development"
    DEBUG: bool = True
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

    CORS_ORIGINS: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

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

    @field_validator("JWT_SECRET_KEY")
    @classmethod
    def reject_default_secret_in_production(cls, value: str, info) -> str:
        env = info.data.get("APP_ENV", "development")
        if env in ("staging", "production") and "dev-only" in value:
            raise ValueError("JWT_SECRET_KEY must be set to a secure secret outside development.")
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
