import json
import logging
import os
import secrets
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError
from sqlalchemy import Engine, func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.database import PILOT_REVISION
from app.db.models import AuditLog, AuthSession, User
from app.main import create_app
from app.operations import check_partition, create_account, prune_sessions


def test_readiness_tracks_image_schema() -> None:
    path = Path(__file__).resolve().parents[2] / "backend/alembic.ini"
    assert PILOT_REVISION == ScriptDirectory.from_config(Config(str(path))).get_current_head()


@pytest.mark.parametrize(
    "origin",
    [
        "http://localhost:5173",
        "https://*.example.invalid",
        "https://example.invalid/path",
        "https://me@example.invalid",
    ],
)
def test_pilot_rejects_unsafe_origins(origin: str) -> None:
    with pytest.raises(ValidationError):
        Settings(
            app_env="production",
            postgres_password=SecretStr("fixture"),
            cors_origins=[origin],
        )


def test_safe_events(tmp_path: Path, caplog: pytest.LogCaptureFixture) -> None:
    secret_file = tmp_path / "secret"
    secret_file.write_text("fixture\n", encoding="utf-8")
    config = Settings(
        app_env="production",
        postgres_password=None,
        postgres_password_file=secret_file,
        cors_origins=["https://clinic.invalid"],
    )
    assert config.database_url and config.database_url.password == "fixture"
    app = create_app(config)

    @app.get("/private-test")
    def broken() -> None:
        raise RuntimeError("private-value")

    with (
        caplog.at_level(logging.INFO, logger="medicinemap.http"),
        TestClient(app) as client,
    ):
        response = client.get(
            "/private-test?q=private-value", headers={"X-Request-ID": "private-value"}
        )
    assert response.status_code == 500 and "private-value" not in response.text
    events = [json.loads(r.message) for r in caplog.records if r.name == "medicinemap.http"]
    assert len(events) == 1
    assert set(events[0]) == {"at", "status", "request_id", "event", "duration_ms"}
    assert events[0]["request_id"] == response.headers["X-Request-ID"]
    assert "private-value" not in str(events)


@pytest.mark.integration
@pytest.mark.skipif(os.getenv("RUN_POSTGIS_TESTS") != "1", reason="requires PostGIS")
def test_operator_lifecycle(migrated: Engine) -> None:
    now = datetime.now(UTC)
    with Session(migrated) as db, db.begin():
        password = secrets.token_urlsafe(24)
        create_account(db, "operator@example.invalid", password, admin=True)
        with pytest.raises(ValueError, match="administrator already exists"):
            create_account(db, "another@example.invalid", password, admin=True)
        create_account(db, "staff@example.invalid", password, admin=False)
        with pytest.raises(ValueError, match="Account already exists"):
            create_account(db, "staff@example.invalid", password, admin=False)
        user = db.scalars(select(User).where(User.is_admin)).one()
        assert user.password_hash and user.password_hash.startswith("scrypt$")
        for end in (-10, -1, 1):
            db.add(
                AuthSession(
                    user_id=user.id,
                    token_digest=str(end),
                    csrf_digest="fixture",
                    expires_at=now + timedelta(days=end),
                    created_at=now - timedelta(days=11),
                )
            )
        db.flush()
        assert prune_sessions(db, 7, False) == 1
        assert prune_sessions(db, 7, True) == 1
        assert db.scalar(select(func.count()).select_from(AuthSession)) == 2
        assert db.scalar(select(func.count()).select_from(AuditLog)) == 2
        db.add(User(email="demo@example.invalid", is_demo=True))
        db.flush()
        with pytest.raises(ValueError, match="Demo records"):
            check_partition(db)
