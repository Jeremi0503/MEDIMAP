import os
import secrets

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.session import get_session
from app.main import create_app
from app.pharmacies.schemas import Schedule
from app.seed import demo_id, seed


def test_schedule_week_wrap() -> None:
    overnight = {"weekday": 6, "opens_at": "22:00", "closes_at": "02:00"}
    with pytest.raises(ValueError):
        Schedule.model_validate(
            {"hours": [overnight, {"weekday": 0, "opens_at": "01:59", "closes_at": "03:00"}]}
        )
    Schedule.model_validate(
        {"hours": [overnight, {"weekday": 0, "opens_at": "02:00", "closes_at": "03:00"}]}
    )


def test_rate_limit() -> None:
    app = create_app(Settings(discovery_requests_per_minute=1))
    app.dependency_overrides[get_session] = lambda: None
    with TestClient(app) as client:
        assert client.get("/api/v1/pharmacies/nearby", params={"latitude": 999}).status_code == 422
        assert client.get("/api/v1/medicines?q=test").status_code == 429
        limited = client.get("/api/v1/public/products?q=test")
        assert limited.status_code == 429 and limited.headers["Retry-After"] == "60"


@pytest.mark.integration
@pytest.mark.skipif(os.getenv("RUN_POSTGIS_TESTS") != "1", reason="requires PostGIS")
def test_discovery(migrated: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    with Session(migrated) as db, db.begin():
        with monkeypatch.context() as env:
            env.setenv("APP_ENV", "development")
            for role in ("admin", "staff", "manager"):
                env.setenv(f"MEDICINEMAP_DEMO_{role.upper()}_PASSWORD", secrets.token_urlsafe(32))
            seed(db)
        pid = demo_id("product-0")
        for index, (status, age) in enumerate(
            [("out_of_stock", 1), ("available", 25), ("low_stock", 2), ("available", 1)]
        ):
            db.execute(
                text("""INSERT INTO branch_inventory(branch_id,product_id,availability,reported_at,reporter_id)
                VALUES (:bid,:pid,cast(:status AS availability_state),now()-make_interval(hours=>:age),:actor)
                ON CONFLICT (branch_id,product_id) DO UPDATE SET availability=excluded.availability,reported_at=excluded.reported_at"""),
                dict(
                    bid=demo_id(f"branch-{index}"),
                    pid=pid,
                    status=status,
                    age=age,
                    actor=demo_id("manager"),
                ),
            )
        public = db.scalar(text("select public_id from medicine_catalog where id=:id"), {"id": pid})
        second = db.scalar(
            text("select public_id from pharmacy_branches where id=:id"),
            {"id": demo_id("branch-1")},
        )
        boundary = db.scalar(
            text(
                "select ST_Distance(location,ST_SetSRID(ST_MakePoint(121,14.6),4326)::geography)/1000 from pharmacy_branches where public_id=:id"
            ),
            {"id": second},
        )
        for moment, expected in [
            ("2026-01-04 22:00", True),
            ("2026-01-05 01:59", True),
            ("2026-01-05 02:00", False),
        ]:
            assert (
                db.scalar(
                    text(
                        "select branch_interval_open(6,'22:00','02:00',cast(:moment as timestamp))"
                    ),
                    {"moment": moment},
                )
                == expected
            )
        db.execute(
            text("""insert into business_hours(branch_id,weekday,opens_at,closes_at)
            values (:id,6,'22:00','02:00')"""),
            {"id": demo_id("branch-0")},
        )
    root = "/api/v1"
    with TestClient(create_app()) as c:
        query = {"q": "Fictional Product 01", "demo": "true"}
        for path in ("medicines", "medicines/autocomplete"):
            assert c.get(f"{root}/{path}", params=query).json()["items"][0]["id"] == str(public)
        assert c.get(f"{root}/medicines/{public}?demo=true").status_code == 200
        nearby = root + "/pharmacies/nearby"
        coords = {"latitude": "14.6", "longitude": "121", "demo": "true"}
        for radius, included in [(boundary - 0.000001, False), (boundary + 0.000001, True)]:
            rows = c.get(nearby, params={**coords, "radius_km": str(radius)}).json()["items"]
            assert (str(second) in [r["branch_id"] for r in rows]) == included
            assert rows[0]["straight_line_distance_m"] == 0
        for invalid in (
            {"latitude": "1"},
            {"latitude": "NaN", "longitude": "1"},
            {**coords, "radius_km": "51"},
        ):
            assert c.get(nearby, params=invalid).status_code == 422
        options = {**coords, "product_id": str(public)}
        url = root + "/availability"
        rows = c.get(url, params=options).json()["items"]
        assert [r["availability"] for r in rows] == [
            "LOW_STOCK",
            "IN_STOCK",
            "OUT_OF_STOCK",
            "UNCONFIRMED",
        ]
        assert all("quantity" not in r and "reporter_id" not in r for r in rows)
        assert rows[2]["hours"][0]["closes_at"] == "02:00:00"
        assert rows[2]["directions_url"].startswith(
            "https://www.google.com/maps/dir/?api=1&destination="
        )
        assert (
            len(
                c.get(url, params={**options, "open_now": str(rows[2]["open_now"]).lower()}).json()[
                    "items"
                ]
            )
            == 1
        )
        page = c.get(url, params={**options, "page": 2, "page_size": 1}).json()
        assert page["has_more"] and page["items"] == [rows[1]]
        assert c.get(url, params={**options, "availability": "UNCONFIRMED"}).json()["items"] == [
            rows[-1]
        ]
        correction = f"{root}/pharmacies/{second}/corrections"
        assert c.post(correction, json={"issue": "details_incorrect"}).status_code == 404
        assert (
            c.post(correction + "?demo=true", json={"issue": "availability_incorrect"}).status_code
            == 422
        )
        assert (
            c.post(correction + "?demo=true", json={"issue": "details_incorrect"}).status_code
            == 204
        )
        assert (
            c.get(url, params={**options, "sort": "distance"}).json()["items"][0][
                "straight_line_distance_m"
            ]
            == 0
        )
        assert c.get(url, params={**options, "branch_id": str(second)}).json()["items"] == [
            rows[-1]
        ]
        with migrated.begin() as conn:
            assert (
                conn.scalar(
                    text(
                        "select count(*) from accuracy_reports where branch_id is not null and inventory_id is null"
                    )
                )
                == 1
            )
            conn.execute(
                text(
                    "update pharmacy_branches set verification_state='suspended' where public_id=:id"
                ),
                {"id": second},
            )
        assert c.get(f"{root}/pharmacies/{second}?demo=true").status_code == 404
        assert (
            c.post(correction + "?demo=true", json={"issue": "details_incorrect"}).status_code
            == 404
        )
        assert len(c.get(url, params=options).json()["items"]) == 3
        assert c.get(f"{root}/medicines/{public}").status_code == 404
