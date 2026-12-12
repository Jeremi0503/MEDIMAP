import hashlib
import os
import secrets

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.models import User
from app.main import create_app
from app.seed import credential


def test_api_input_budget() -> None:
    with TestClient(create_app()) as c:
        assert c.post("/api/v1/session", content=b" " * 1048577).status_code == 413
        assert c.get("/api/v1/health", params={"q": "x" * 8193}).status_code == 414


@pytest.mark.integration
@pytest.mark.skipif(os.getenv("RUN_POSTGIS_TESTS") != "1", reason="requires PostGIS")
def test_production_session_lifecycle(migrated: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    password = secrets.token_urlsafe(32)
    monkeypatch.setenv("MEDICINEMAP_DEMO_STAFF_PASSWORD", password)
    email = "review@example.invalid"
    with Session(migrated) as db, db.begin():
        db.add(User(email=email, password_hash=credential("staff")))
    cfg = Settings(app_env="production", cors_origins=["https://testserver"])
    with TestClient(create_app(cfg), base_url="https://testserver") as c:
        creds = {"email": email, "password": password}
        assert c.post("/api/v1/session", json=creds).status_code == 403
        c.headers["origin"] = "https://testserver"
        login = c.post("/api/v1/session", json=creds)
        assert login.status_code == 200
        cookies = login.headers.get_list("set-cookie")
        session = next(v.lower() for v in cookies if v.startswith("medicinemap_session="))
        assert all(
            attribute in session
            for attribute in ("httponly", "secure", "samesite=strict", "max-age=28800")
        )
        assert c.get("/docs").status_code == 404
        assert c.get("/api/v1/admin/profile").status_code == 403
        assert c.delete("/api/v1/session").status_code == 403
        c.headers["x-csrf-token"] = c.cookies["medicinemap_csrf"]
        token = c.cookies["medicinemap_session"]
        c.headers["origin"] = "https://untrusted.invalid"
        assert c.delete("/api/v1/session").status_code == 403
        c.headers["origin"] = "https://testserver"
        assert c.delete("/api/v1/session").status_code == 204
        c.cookies.set("medicinemap_session", token)
        assert c.get("/api/v1/pharmacy/workspaces").status_code == 401
        c.cookies.clear()
        assert c.post("/api/v1/session", json=creds).status_code == 200
        digest = hashlib.sha256(c.cookies["medicinemap_session"].encode()).hexdigest()
        with migrated.begin() as dbconn:
            dbconn.execute(
                text(
                    "update auth_sessions set created_at=now()-interval '9 hours', expires_at=now()-interval '1 second' where token_digest=:digest"
                ),
                {"digest": digest},
            )
        assert c.get("/api/v1/pharmacy/workspaces").status_code == 401

        # Force a deterministic window for the default ten-attempt policy.
        monkeypatch.setattr("app.api.v1.discovery.monotonic", lambda: 60000.0)
        for _ in range(10):
            assert (
                c.post("/api/v1/session", json={**creds, "password": "invalid"}).status_code == 401
            )
        assert c.post("/api/v1/session", json=creds).status_code == 429
