import os
import secrets
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.orm import Session

from app.api.v1.imports import HEADERS, export_csv, parse
from app.core.config import Settings
from app.main import create_app
from app.seed import demo_id, seed

HEADER = ",".join(HEADERS) + "\n"


def test_csv_fields_and_spreadsheet_escape() -> None:
    pid = uuid4()
    _, errors = parse(
        (
            HEADER + f"{pid},false,IN_STOCK,,0\n{pid},false,IN_STOCK,,0\n{uuid4()},true,,=-3,0\n"
        ).encode()
    )
    assert [e["row"] for e in errors] == [3, 4]
    assert export_csv([[" =1", "+2", "@cmd", "-4", "\t5"]]).startswith("' =1,'+2,'@cmd,'-4,'\t5")


@pytest.mark.integration
@pytest.mark.skipif(os.getenv("RUN_POSTGIS_TESTS") != "1", reason="requires PostGIS")
def test_import_reporting_and_metrics(migrated: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    pwd = secrets.token_urlsafe(32)
    with monkeypatch.context() as env, Session(migrated) as db, db.begin():
        env.setenv("APP_ENV", "development")
        for role in ("ADMIN", "MANAGER", "STAFF"):
            env.setenv(f"MEDICINEMAP_DEMO_{role}_PASSWORD", pwd)
        seed(db)
    b = demo_id("branch-0")
    path = f"/api/v1/pharmacy/branches/{b}"
    pid = demo_id("product-0")
    content = (HEADER + f"{pid},true,,2,3\n{demo_id('product-6')},false,OUT_OF_STOCK,,0\n").encode()
    with TestClient(
        create_app(Settings(cors_origins=["http://testserver"])), raise_server_exceptions=False
    ) as c:
        c.headers["origin"] = "http://testserver"

        def login(role: str) -> None:
            assert (
                c.post(
                    "/api/v1/session", json={"email": role + "@demo.invalid", "password": pwd}
                ).status_code
                == 200
            )
            c.headers["x-csrf-token"] = c.cookies["medicinemap_csrf"]

        def upload(endpoint: str, body: bytes = content) -> tuple[int, dict[str, object]]:
            r = c.post(
                path + "/imports/" + endpoint, content=body, headers={"content-type": "text/csv"}
            )
            return r.status_code, r.json()

        assert upload("preview")[0] == 401
        login("staff")
        assert (
            c.get(path.replace(str(b), str(demo_id("branch-3"))) + "/imports/template").status_code
            == 404
        )
        assert c.get("/api/v1/admin/analytics").status_code == 403
        assert upload("preview", b"x" * 262145)[0] == 413
        assert upload("preview", b"bad,header")[0] == 422
        assert upload("preview", (HEADER + ("\n" * 501)).encode())[0] == 413
        invalid = upload("preview", content + f"{uuid4()},false,IN_STOCK,,\n".encode())[1]
        assert invalid["id"] is None and invalid["errors"] == [
            {"row": 4, "message": "Product unavailable in approved branch catalog"}
        ]
        before = c.get(path + "/analytics").json()
        assert (
            before["records"] == 5
            and before["fresh_percent"] == 60
            and before["active_branches"] == 1
        )
        assert before["updates_week"] == 5
        first = upload("preview")[1]["id"]
        second = upload("preview")[1]["id"]
        assert c.get(path + "/analytics").json() == before
        assert upload(f"{first}/confirm", content.replace(b",2,", b",4,"))[0] == 409
        login("manager")
        assert upload(f"{first}/confirm")[0] == 404
        login("staff")
        # Force the second row to fail after the first update has flushed.
        with migrated.begin() as conn:
            conn.execute(
                text(
                    "ALTER TABLE branch_inventory ADD CONSTRAINT fixture_insert_failure CHECK (update_source <> 'csv_import' OR quantity IS NOT NULL)"
                )
            )
        failed = c.post(
            path + f"/imports/{first}/confirm",
            content=content,
            headers={"content-type": "text/csv"},
        )
        assert failed.status_code == 500
        assert c.get(path + "/analytics").json() == before
        assert all(r["applied_at"] is None for r in c.get(path + "/imports").json())
        with migrated.begin() as conn:
            conn.execute(
                text("ALTER TABLE branch_inventory DROP CONSTRAINT fixture_insert_failure")
            )
        expected = {"created": 1, "updated": 1}
        assert upload(f"{first}/confirm") == (200, expected)
        assert upload(f"{first}/confirm") == (200, expected)
        assert upload(f"{second}/confirm")[0] == 409
        after = c.get(path + "/analytics").json()
        assert after["records"] == 6 and after["updates_week"] == 7 and after["low_stock"] == 1
        assert (
            round(float(after["fresh_percent"]), 1) == 66.7
            and sum(after[k] for k in ("low_stock", "in_stock", "out_of_stock", "unconfirmed")) == 6
        )
        with migrated.connect() as conn:
            public = conn.scalar(
                text("select public_id from pharmacy_branches where id=:id"), {"id": b}
            )
        post = f"/api/v1/pharmacies/{public}/corrections?demo=true"
        c.cookies.clear()
        for reason in (
            "incorrect_hours",
            "incorrect_contact",
            "incorrect_location",
            "other_accuracy",
            "incorrect_hours",
        ):
            assert c.post(post, json={"issue": reason}).status_code == 204
        assert (
            c.post(
                post, json={"issue": "incorrect_hours", "notes": "do not accept free text"}
            ).status_code
            == 422
        )
        assert c.post(post, json={"issue": "incorrect_hours"}).status_code == 204
        assert c.post(post, json={"issue": "incorrect_hours"}).status_code == 429
        login("admin")
        assert c.get("/api/v1/admin/analytics").json()["unresolved_reports"] == 4
        assert (
            c.get("/api/v1/admin/audit?action=import.applied").json()["items"][0]["resource_id"]
            == first
        )
