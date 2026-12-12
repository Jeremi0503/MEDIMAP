import os
import secrets
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select, text
from sqlalchemy.orm import Session
from test_onboarding import account, login

from app.api.v1.inventory import Report, calculated
from app.core.config import Settings
from app.db.models import BranchMembership, MedicineProduct
from app.main import create_app
from app.seed import demo_id, seed


@pytest.mark.parametrize(
    ("qty", "expected"),
    [(0, "out_of_stock"), (1, "low_stock"), (3, "low_stock"), (4, "available")],
)
def test_threshold(qty: int, expected: str) -> None:
    assert calculated(qty, 3) == expected


@pytest.mark.parametrize(
    "fields",
    [
        {"tracking_enabled": False},
        {"tracking_enabled": True, "quantity": -1},
        {"tracking_enabled": True, "quantity": 1, "status": "LOW_STOCK"},
        {"tracking_enabled": False, "quantity": 1, "status": "IN_STOCK"},
        {"tracking_enabled": True, "quantity": True},
    ],
)
def test_invalid(fields: dict[str, object]) -> None:
    with pytest.raises(ValueError):
        Report.model_validate(dict(expected_version=0, **fields))


@pytest.mark.integration
@pytest.mark.skipif(os.getenv("RUN_POSTGIS_TESTS") != "1", reason="requires PostGIS")
def test_inventory_workflow(migrated: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    with Session(migrated) as db, db.begin():
        with monkeypatch.context() as env:
            env.setenv("APP_ENV", "development")
            for role in ("admin", "manager", "staff"):
                env.setenv(
                    f"MEDICINEMAP_DEMO_{role.upper()}_PASSWORD",
                    secrets.token_urlsafe(32),
                )
            seed(db)
        staff = account(db, "inventory")
        bid = demo_id("branch-0")
        pid = demo_id("product-6")
        db.add(BranchMembership(user_id=staff[0], branch_id=bid, role="staff"))
        public = db.scalar(select(MedicineProduct.public_id).where(MedicineProduct.id == pid))
        for offset, expected in [
            ("23:59:59.999999", "available"),
            ("24:00:00", "unconfirmed"),
            ("24:00:01", "unconfirmed"),
        ]:
            assert (
                db.scalar(
                    text(
                        "SELECT inventory_status('available',now()-cast(:offset as interval),now())"
                    ),
                    {"offset": offset},
                )
                == expected
            )
        assert db.scalar(text("SELECT inventory_status('available',NULL,now())")) == "unconfirmed"
    config = Settings(cors_origins=["http://testserver"], inventory_freshness_hours=1)
    path = f"/api/v1/pharmacy/branches/{bid}/reports"
    item = f"{path}/{pid}"
    tracked = {
        "expected_version": 0,
        "tracking_enabled": True,
        "quantity": 3,
        "low_stock_threshold": 3,
    }
    with TestClient(create_app(config)) as c:
        assert c.put(item, json=tracked).status_code == 401
        login(c, staff)
        assert (
            c.put(item.replace(str(bid), str(demo_id("branch-2"))), json=tracked).status_code == 404
        )
        created = c.put(item, json=tracked)
        assert created.status_code == 200, created.text
        assert created.json()["status"] == "LOW_STOCK"
        assert c.put(item, json=tracked).status_code == 409
        changed = c.patch(
            item + "/threshold", json={"expected_version": 1, "low_stock_threshold": 2}
        ).json()
        assert (
            changed["status"] == "IN_STOCK"
            and changed["last_confirmed_at"] == created.json()["last_confirmed_at"]
        )
        with ThreadPoolExecutor(max_workers=2) as pool:
            codes = list(
                pool.map(
                    lambda _: c.post(item + "/reconfirm", json={"expected_version": 2}).status_code,
                    range(2),
                )
            )
        assert sorted(codes) == [200, 409]
        selection = {"product_id": str(pid), "expected_version": 3}
        assert (
            c.post(path + "/reconfirm", json={"products": [selection, selection]}).status_code
            == 422
        )
        assert (
            c.post(
                path + "/reconfirm",
                json={
                    "products": [
                        selection,
                        {
                            "product_id": str(demo_id("product-2")),
                            "expected_version": 99,
                        },
                    ]
                },
            ).status_code
            == 409
        )
        assert c.post(path + "/reconfirm", json={"products": [selection]}).status_code == 200
        history = c.get(item + "/history").json()
        assert [h["update_source"] for h in history] == [
            "bulk_reconfirmed",
            "reconfirmed",
            "settings",
            "quantity",
        ]
        listing = c.get(path, params={"status": "IN_STOCK", "stale": "false", "limit": 1}).json()
        assert listing[0]["product_id"] == str(pid)
        url = f"/api/v1/public/products/{public}/availability"
        assert c.get(url).status_code == 404
        result = c.get(url, params={"demo": "true"}).json()
        assert all(
            set(r)
            == {
                "availability",
                "branch_id",
                "product_id",
                "last_confirmed_at",
                "is_demo",
            }
            for r in result
        )
        assert any(r["availability"] == "IN_STOCK" for r in result)
        manual = c.put(
            item,
            json={
                "expected_version": 4,
                "tracking_enabled": False,
                "status": "UNCONFIRMED",
            },
        )
        assert manual.json()["last_confirmed_at"] is None
        assert c.post(item + "/reconfirm", json={"expected_version": 5}).status_code == 409
        assert any(
            r["product_id"] == str(pid) for r in c.get(path, params={"stale": "true"}).json()
        )

        with migrated.begin() as conn:
            conn.execute(
                text("UPDATE medicine_catalog SET reviewer_id=NULL WHERE id=:pid"), {"pid": pid}
            )
            assert (
                conn.scalar(
                    text("SELECT count(*) FROM public_inventory WHERE product_id=:id"),
                    {"id": public},
                )
                == 0
            )
        assert c.get(url, params={"demo": "true"}).status_code == 404
