"""Integration coverage for the administrator workbench and its public boundaries."""

import os
import secrets
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import Engine, text
from sqlalchemy.orm import Session

from app import alerts
from app.core.config import Settings
from app.main import create_app
from app.seed import seed

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("RUN_POSTGIS_TESTS") != "1", reason="requires PostGIS"),
]
root = "/api/v1/"
base = root + "admin/"


@pytest.fixture
def client(migrated: Engine, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    password = secrets.token_urlsafe(32)
    with monkeypatch.context() as env, Session(migrated) as db, db.begin():
        env.setenv("APP_ENV", "development")
        for role in ("ADMIN", "STAFF", "MANAGER"):
            env.setenv("MEDICINEMAP_DEMO_" + role + "_PASSWORD", password)
        seed(db)
    with TestClient(create_app(Settings(cors_origins=["http://testserver"]))) as c:
        c.headers["origin"] = "http://testserver"
        assert c.get(base + "policy").status_code == 401
        for role in ("staff", "admin"):
            res = c.post(
                root + "session", json={"email": role + "@demo.invalid", "password": password}
            )
            assert res.status_code == 200
            c.headers["x-csrf-token"] = c.cookies["medicinemap_csrf"]
            if role == "staff":
                for path in [
                    "policy",
                    "coverage",
                    "demand",
                    "system",
                    "investigators",
                    "notices",
                    "trends",
                    "evidence/00000000-0000-0000-0000-000000000000",
                ]:
                    assert c.get(base + path).status_code == 403
        yield c


def test_private_evidence_and_license(client: TestClient) -> None:
    c = client
    branch = c.get(base + "coverage?mode=verified").json()["items"][0]
    url = base + "branches/" + branch["id"]
    detail = c.get(root + "pharmacy/branches/" + branch["id"]).json()
    path = url + "/evidence?label=Sample"
    assert (
        c.post(path, content=b"<svg/>", headers={"content-type": "image/svg+xml"}).status_code
        == 415
    )
    headers = {"content-type": "image/png"}
    assert c.post(path, content=b"invalid", headers=headers).status_code == 422
    assert c.post(path, content=b"0" * 1048577, headers=headers).status_code == 413
    stream = BytesIO()
    Image.new("RGB", (4, 4)).save(stream, format="PNG")
    assert (
        c.post(
            path, content=stream.getvalue(), headers={**headers, "x-csrf-token": "bad"}
        ).status_code
        == 403
    )
    doc = c.post(path, content=stream.getvalue(), headers=headers).json()
    file = base + "evidence/" + doc["id"]
    response = c.get(file)
    assert (
        response.headers["content-type"] == "image/jpeg"
        and "no-store" in response.headers["cache-control"]
    )
    assert response.content.startswith(b"\xff\xd8")
    assert c.post(
        file + "/reviews", json={"outcome": "accepted", "note": "Fictional image reviewed"}
    ).is_success
    meta = c.get(url + "/evidence").json()["items"][0]
    assert meta["decisions"][0]["outcome"] == "accepted" and "content" not in meta
    assert (
        c.get(base + "coverage?mode=verified").json()["items"]
        == c.get(base + "coverage").json()["items"]
    )
    assert (
        c.patch(
            url + "/license",
            json={
                "license_reference": "Demo change",
                "reason": "Correct reference",
                "expected_revision": detail["revision"],
            },
        ).json()["status"]
        == "pending"
    )
    assert len(c.get(root + "public/branches?demo=true").json()["items"]) == 4
    c.cookies.clear()
    assert c.get(file).status_code == 401


def test_recall_and_package_history(client: TestClient) -> None:
    c = client
    products = c.get(base + "products?demo=true").json()["items"]
    item = products[0]
    url = base + "products/" + item["id"]
    public = root + "public/products/" + item["public_id"] + "?demo=true"
    assert c.get(public).status_code == 200
    code = {
        "code": "MMTEST-123",
        "unit": "pack",
        "packaging": "case",
        "factor": 8,
        "expected_revision": item["revision"],
        "reason": "Demo",
    }
    saved = c.post(url + "/barcodes", json=code).json()
    assert (
        c.post(
            base + "products/" + products[1]["id"] + "/barcodes",
            json={**code, "expected_revision": products[1]["revision"]},
        ).status_code
        == 409
    )
    action = {"active": True, "expected_revision": saved["revision"], "reason": "Demo recall"}
    recalled = c.patch(url + "/recall", json=action).json()
    assert recalled["recalled_at"] and not recalled["listed"]
    assert c.get(public).status_code == 404
    assert c.get(url).json()["recalled_at"]
    assert (
        c.patch(
            url + "/approval",
            json={
                "expected_revision": recalled["revision"],
                "reason": "Demo",
                "listed": True,
                "verified_optional_fields": True,
            },
        ).status_code
        == 409
    )
    assert c.patch(url + "/recall", json={**action, "active": False}).status_code == 409
    assert (
        c.patch(
            url + "/recall",
            json={**action, "active": False, "expected_revision": recalled["revision"]},
        ).json()["approval"]
        == "draft"
    )
    assert c.get(public).status_code == 404
    events = c.get(url + "/history").json()["items"]
    assert [e["action"] for e in events] == [
        "catalog.released",
        "catalog.recalled",
        "catalog.barcode_added",
    ]
    assert events[0]["snapshot"]["barcodes"][0]["factor"] == 8


def test_controls_and_notices(client: TestClient, migrated: Engine) -> None:
    c = client
    p = c.get(base + "policy").json()
    assert c.get(base + "system").json()["database"]
    assert len(c.get(base + "trends").json()) == 14
    assert c.get(base + "trends?start=2019-01-01&end=2020-01-01").status_code == 422
    assert c.get(base + "coverage?location=" + p["locations"][0]["id"]).is_success
    assert c.get(base + "coverage?radius=999").status_code == 422
    area = {"name": "Demo test area", "latitude": 15, "longitude": 120, "active": True}
    location = c.post(base + "locations", json=area).json()
    scope = root + "platform?demo=true"
    assert any(x["name"] == area["name"] for x in c.get(scope).json()["locations"])
    assert c.post(
        base + "locations", json={**area, "id": location["id"], "active": False}
    ).is_success
    now = datetime.now(UTC)
    notice = {
        "title": "Demo",
        "message": "Sample",
        "kind": "maintenance",
        "audience": "admin",
        "starts_at": (now - timedelta(minutes=1)).isoformat(),
        "ends_at": (now + timedelta(hours=1)).isoformat(),
    }
    assert c.post(base + "notices", json=notice).is_success
    assert len(c.get(root + "workspace/notices").json()["notices"]) == 1
    assert not c.get(scope).json()["notices"]
    announcement = c.post(base + "notices", json={**notice, "audience": "public"}).json()
    assert (
        len(c.get(scope).json()["notices"]) == 1 and not c.get(root + "platform").json()["notices"]
    )
    assert c.patch(base + "notices/" + announcement["id"]).is_success
    assert not c.get(scope).json()["notices"]
    with migrated.begin() as db:
        db.execute(
            text(
                "UPDATE branch_inventory SET reported_at=now()-interval '2 hours' WHERE reported_at IS NOT NULL"
            )
        )
    assert float(c.get(base + "overview").json()["stale_percent"]) < 100
    settings = {
        "expected_revision": p["revision"],
        "freshness_hours": 1,
        "threshold": 9,
        "maintenance": False,
        "reports_enabled": False,
        "location_enabled": False,
        "alerts_enabled": False,
        "reason": "Demo policy",
    }
    assert c.patch(base + "policy", json={**settings, "freshness_hours": 0}).status_code == 422
    save = c.patch(base + "policy", json=settings).json()
    assert c.patch(base + "policy", json=settings).status_code == 409
    assert float(c.get(base + "overview").json()["stale_percent"]) == 100
    assert c.get(root + "workspace/notices").json()["threshold"] == 9
    assert not c.get(scope).json()["reports_enabled"]
    assert c.patch(
        base + "policy",
        json={**settings, "expected_revision": save["revision"], "maintenance": True},
    ).is_success
    assert c.get(scope).json()["maintenance"]
    assert c.get(root + "public/branches?demo=true").status_code == 503
    assert c.get(root + "public/branches").is_success
    assert c.get(base + "policy").is_success


def test_case_history_and_coarse_watch_counts(client: TestClient, migrated: Engine) -> None:
    c = client
    with migrated.begin() as db:
        rid = db.scalar(
            text(
                "INSERT INTO accuracy_reports(inventory_id,issue) SELECT id,'availability_incorrect' FROM branch_inventory LIMIT 1 RETURNING id"
            )
        )
    case = base + "accuracy-reports/" + str(rid)
    uid = c.get(base + "investigators").json()[0]["id"]
    payload = {
        "action": "investigate",
        "expected_revision": 1,
        "assignee_id": uid,
        "priority": "urgent",
        "note": "Check the demonstration record",
    }
    assert c.patch(case, json=payload).status_code == 204
    assert c.patch(case, json=payload).status_code == 409
    assert c.get(base + "accuracy-reports?priority=urgent").json()["items"][0]["assignee_id"] == uid
    assert len(c.get(base + "coverage?mode=unresolved").json()["items"]) == 1
    assert c.patch(case, json={"action": "resolved", "expected_revision": 2}).status_code == 204
    assert not c.get(base + "coverage?mode=unresolved").json()["items"]
    assert c.get(case + "/history").json()["items"][1]["note"] == payload["note"]
    for n in (9, 10):
        with migrated.begin() as db:
            db.execute(
                text("""WITH inserted AS (
            INSERT INTO customers(email,password_hash,is_demo) SELECT concat(i,'@demo.invalid'),'disabled',true FROM generate_series(1,:n) i
             ON CONFLICT DO NOTHING RETURNING id)
            INSERT INTO customer_saved(customer_id,branch_id,product_ids)
            SELECT id,(SELECT public_id FROM pharmacy_branches ORDER BY id LIMIT 1),ARRAY[(SELECT public_id FROM medicine_catalog ORDER BY id LIMIT 1)] FROM inserted"""),
                {"n": n},
            )
        cells = c.get(base + "demand").json()
        if n < 10:
            assert not cells
        else:
            assert len(cells) == 1 and cells[0]["band"] == "10–29"
            assert set(cells[0]) == {"latitude", "longitude", "band"}


def test_notification_pause_failure_retry_and_deduplication(
    client: TestClient, migrated: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Mock the eligible view and the relay on one isolated connection. No network calls.
    attempts: list[str] = []

    def relay(cfg: Settings, key: str, email: str | None, subscription: object) -> None:
        assert email == "sample@example.invalid" and subscription is None
        attempts.append(key)
        if len(attempts) == 1:
            raise OSError("test outage")

    monkeypatch.setattr(alerts, "deliver", relay)
    cfg = Settings()
    with migrated.connect() as conn, conn.begin(), Session(conn) as db:
        db.execute(
            text("""CREATE TEMP VIEW public_inventory AS SELECT p.branch_id,p.product_id,
            false is_demo,now() reported_at,'available'::text availability
            FROM public.public_inventory p LIMIT 1""")
        )
        watch = db.scalar(
            text("""WITH sample AS (INSERT INTO customers(email,password_hash,is_demo,email_alerts)
        VALUES('sample@example.invalid','disabled',false,true) RETURNING id)
        INSERT INTO customer_saved(customer_id,branch_id,product_ids,created_at)
        SELECT sample.id,i.branch_id,ARRAY[i.product_id],now()-interval '1 minute' FROM public_inventory i,sample RETURNING id""")
        )
        db.execute(text("UPDATE platform_policies SET alerts_enabled=false WHERE NOT is_demo"))
        assert alerts.dispatch(db, cfg) == 0 and not attempts
        db.execute(text("UPDATE platform_policies SET alerts_enabled=true WHERE NOT is_demo"))
        db.info.clear()
        assert alerts.dispatch(db, cfg) == 1
        assert db.scalar(text("SELECT sum(failures) FROM job_runs")) == 1
        assert alerts.dispatch(db, cfg) == 0
        assert alerts.dispatch(db, cfg) == 0
        assert attempts == [str(watch), str(watch)]
        assert (
            db.scalar(text("SELECT count(*) FROM customer_saved WHERE delivered_at IS NOT NULL"))
            == 1
        )
        db.execute(text("DROP VIEW pg_temp.public_inventory"))
