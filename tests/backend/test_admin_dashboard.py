import os
import secrets

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.main import create_app
from app.seed import seed

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("RUN_POSTGIS_TESTS") != "1", reason="requires PostGIS"),
]


def test_governance(migrated: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    password = secrets.token_urlsafe(32)
    with monkeypatch.context() as env, Session(migrated) as db, db.begin():
        env.setenv("APP_ENV", "development")
        for role in ("ADMIN", "STAFF", "MANAGER"):
            env.setenv(f"MEDICINEMAP_DEMO_{role}_PASSWORD", password)
        seed(db)
    with migrated.begin() as conn:
        stock = conn.execute(
            text("select id,version,reported_at from branch_inventory limit 1")
        ).one()
        rid = conn.scalar(
            text(
                "insert into accuracy_reports(inventory_id,issue) values (:id,'availability_incorrect') returning id"
            ),
            {"id": stock.id},
        )
    with TestClient(create_app(Settings(cors_origins=["http://testserver"]))) as c:
        base = "/api/v1/admin/"
        c.headers["origin"] = "http://testserver"
        for role in ["staff", "admin"]:
            assert (
                c.post(
                    "/api/v1/session", json={"email": role + "@demo.invalid", "password": password}
                ).status_code
                == 200
            )
            c.headers["x-csrf-token"] = c.cookies["medicinemap_csrf"]
            for path in (
                "overview",
                "audit",
                "profile",
                "registrations",
                "accuracy-reports",
                "users",
            ):
                assert c.get(base + path).status_code == (403 if role == "staff" else 200)
            if role == "staff":
                assert (
                    c.patch(
                        base + "accuracy-reports/" + str(rid), json={"action": "resolved"}
                    ).status_code
                    == 403
                )
        stats = c.get(base + "overview").json()
        assert stats["approved_products"] == 25 and stats["pending_reports"] == 1
        for action in ["request_reconfirmation", "reviewed", "resolved"]:
            assert (
                c.patch(base + "accuracy-reports/" + str(rid), json={"action": action}).status_code
                == 204
            )
        assert c.get(base + "accuracy-reports?status=resolved").json()["items"][0][
            "reconfirmation_requested_at"
        ]
        assert c.get(base + "audit?action=accuracy.resolved").json()["items"][0][
            "resource_id"
        ] == str(rid)
        admin = c.get(base + "users?q=admin").json()["items"][0]
        assert c.patch(base + "users/" + admin["id"], json={"active": False}).status_code == 403
        assert (
            c.patch(
                base + "users/" + admin["id"], json={"active": True, "is_admin": True}
            ).status_code
            == 422
        )
        assert c.get(base + "registrations?page_size=1").json()["has_more"]
    with migrated.begin() as conn:
        assert (
            conn.execute(
                text("select id,version,reported_at from branch_inventory where id=:id"),
                {"id": stock.id},
            ).one()
            == stock
        )
