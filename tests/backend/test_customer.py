import os
import secrets

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.orm import Session

from app.alerts import dispatch
from app.core.config import Settings
from app.main import create_app
from app.seed import seed

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("RUN_POSTGIS_TESTS") != "1", reason="requires PostGIS"),
]


def test_finder_and_personal_data(migrated: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    with Session(migrated) as db, db.begin(), monkeypatch.context() as env:
        env.setenv("APP_ENV", "development")
        for name in ["STAFF", "ADMIN", "MANAGER"]:
            env.setenv("MEDICINEMAP_DEMO_" + name + "_PASSWORD", secrets.token_urlsafe(20))
        seed(db)
    origin = "https://testserver"
    cfg = Settings(cors_origins=[origin])
    root = "/api/v1/customer/"
    demo = "?demo=true"
    with TestClient(create_app(cfg), base_url=origin) as client:
        products = client.get("/api/v1/medicines?q=Demo&demo=true").json()["items"]
        ids = [p["id"] for p in products]
        body = {"product_ids": [ids[0], ids[1], ids[5]], "demo": True}
        response = client.post("/api/v1/finder", json=body)
        assert response.status_code == 200
        rows = response.json()["items"]
        assert len(rows) == 2 and len(rows[0]["observations"]) == 2
        assert "quantity" not in response.text and "reporter" not in response.text
        assert not client.post("/api/v1/finder", json={**body, "complete_only": True}).json()[
            "items"
        ]
        assert client.post("/api/v1/finder", json={**body, "demo": False}).status_code == 404
        assert client.post("/api/v1/finder", json={"product_ids": [ids[0]] * 2}).status_code == 422
        branch = rows[0]["branch_id"]
        single = client.post("/api/v1/finder", json={**body, "branch_id": branch})
        assert [b["branch_id"] for b in single.json()["items"]] == [branch]
        filters = {"demo": "true", "q": "Fictional", "strength": "strength", "form": "FORM"}
        assert client.get("/api/v1/medicines/autocomplete", params=filters).json()["items"]
        filters["form"] = "missing"
        assert not client.get("/api/v1/medicines/autocomplete", params=filters).json()["items"]
        with migrated.begin() as conn:
            conn.execute(
                text("""insert into business_hours(branch_id,weekday,opens_at,closes_at)
               select id,d,t.a,t.b from pharmacy_branches cross join generate_series(0,6) as d
               cross join (values ('00:00'::time,'12:00'::time),('12:00'::time,'00:00'::time)) t(a,b)
               where public_id=:id"""),
                {"id": branch},
            )
        nearby = client.get(
            "/api/v1/pharmacies/nearby?latitude=14.6&longitude=121&demo=true&always_open=true"
        )
        assert [b["branch_id"] for b in nearby.json()["items"]] == [branch]
        creds = {"email": "private@example.invalid", "password": secrets.token_urlsafe(20)}
        assert client.post(root + "register" + demo, json=creds).status_code == 403
        client.headers["origin"] = origin
        assert client.post(root + "register" + demo, json=creds).status_code == 204
        assert client.get("/api/v1/admin/profile").status_code == 401
        assert client.get(root + "profile").status_code == 401
        assert client.post(root + "saved" + demo, json={"branch_id": branch}).status_code == 403
        client.headers["x-csrf-token"] = client.cookies["mm_customer_csrf"]
        assert client.patch(root + "channels" + demo, json={"email": True}).status_code == 409
        positive = next(
            item["product_id"]
            for item in rows[0]["observations"]
            if item["availability"] in {"IN_STOCK", "LOW_STOCK"}
        )
        active = {"branch_id": branch, "product_ids": [positive]}
        assert client.post(root + "saved" + demo, json=active).status_code == 409
        for entry in (
            {"branch_id": branch},
            {"product_ids": ids[:2]},
            {"branch_id": branch, "product_ids": [ids[3]]},
        ):
            assert client.post(root + "saved" + demo, json=entry).status_code == 204
        profile = client.get(root + "profile" + demo).json()
        assert len(profile["saved"]) == 3 and not profile["saved"][0]["restocked_at"]
        with migrated.begin() as conn:
            conn.execute(
                text("""UPDATE branch_inventory SET availability='available',reported_at=now()
               WHERE product_id=(SELECT id FROM medicine_catalog WHERE public_id=:pid)"""),
                {"pid": ids[3]},
            )
        assert client.get(root + "profile" + demo).json()["saved"][0]["restocked_at"]
        with Session(migrated) as db:
            assert dispatch(db, cfg) == 0
        assert client.delete(root + "session" + demo).status_code == 204
        assert client.get(root + "profile" + demo).status_code == 401
        assert client.post(root + "session" + demo, json=creds).status_code == 204
        client.headers["x-csrf-token"] = client.cookies["mm_customer_csrf"]
        assert client.delete(root + "profile" + demo).status_code == 204
        with migrated.begin() as conn:
            assert conn.scalar(text("SELECT count(*) FROM customer_saved")) == 0
            assert conn.scalar(text("SELECT count(*) FROM users")) == 3
