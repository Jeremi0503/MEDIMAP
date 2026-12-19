from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

ROOT_ENV_FILE = Path(__file__).resolve().parents[3] / ".env"
LOCAL_ORIGINS = ("http://localhost:5173", "http://127.0.0.1:5173")


class Settings(BaseSettings):
    discovery_requests_per_minute: int = Field(default=120, ge=1, le=10000)
    inventory_freshness_hours: int = Field(default=24, ge=1, le=8760)
    model_config = SettingsConfigDict(
        env_file=ROOT_ENV_FILE, env_file_encoding="utf-8", extra="ignore"
    )

    app_env: Literal["development", "test", "production"] = "development"
    cors_origins: list[str] | None = None
    verification_valid_days: int = Field(default=365, ge=1, le=3650)
    postgres_host: str = "127.0.0.1"
    postgres_port: int = Field(default=5432, ge=1, le=65535)
    postgres_db: str = "medicinemap"
    postgres_user: str = "medicinemap"
    postgres_password: SecretStr | None = None
    postgres_password_file: Path | None = None
    session_retention_days: int = Field(default=7, ge=1, le=90)
    alert_relay_url: str = ""
    alert_relay_token: SecretStr | None = None
    push_public_key: str = ""

    @model_validator(mode="after")
    def deployment_settings(self) -> "Settings":
        if self.postgres_password_file is not None:
            if self.postgres_password:
                raise ValueError("Choose one database credential source")
            self.postgres_password = SecretStr(
                self.postgres_password_file.read_text(encoding="utf-8").rstrip("\r\n")
            )
        if self.app_env == "production":
            if not self.database_url or len(self.allowed_origins) != 1:
                raise ValueError("Production requires database credentials and one HTTPS origin")
            origin = self.allowed_origins[0]
            parsed = urlsplit(origin)
            if (
                parsed.scheme != "https"
                or not parsed.hostname
                or parsed.username is not None
                or "*" in origin
                or origin != f"https://{parsed.netloc}"
            ):
                raise ValueError("Production requires an exact HTTPS origin")
        return self

    @property
    def allowed_origins(self) -> list[str]:
        if self.cors_origins is not None:
            return self.cors_origins
        return list(LOCAL_ORIGINS) if self.app_env == "development" else []

    @property
    def database_url(self) -> URL | None:
        password = self.postgres_password.get_secret_value() if self.postgres_password else ""
        if not password:
            return None
        return URL.create(
            "postgresql+psycopg",
            username=self.postgres_user,
            password=password,
            host=self.postgres_host,
            port=self.postgres_port,
            database=self.postgres_db,
        )
