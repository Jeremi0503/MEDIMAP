import os
import secrets
from datetime import date, timedelta
from typing import Any
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from conftest import CONFIG
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session
from test_onboarding import account, login

from app.api.v1.imports import HEADERS
from app.core.config import Settings
from app.db.models import BranchMembership
from app.main import create_app
from app.seed import demo_id, seed
from app.stock.reports import forecast
from app.stock.sheets import MIME, read_excel, write_excel


def test_workbook_and_forecast() -> None:
    assert read_excel(write_excel([["=formula", "01", "true", "4", "1"]])).startswith(
        b"'=formula,01"
    )
    with pytest.raises(HTTPException):
        read_excel(b"invalid")
    r: dict[str, Any] = dict(quantity=3, daily=2, outgoing=60, lead_days=4, safety_stock=2)
    forecast(r, 30)
    assert (r["days_left"], r["reorder_point"], r["suggested"]) == (1.5, 10, 21)
    r["daily"] = None
    forecast(r, 30)
    assert r["suggested"] is None


@pytest.mark.integration
@pytest.mark.skipif(os.getenv("RUN_POSTGIS_TESTS") != "1", reason="requires PostGIS")
def test_operations(migrated: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    b, d = demo_id("branch-0"), demo_id("branch-1")
    pid, other = str(demo_id("product-6")), str(demo_id("product-7"))
    with Session(migrated) as db, db.begin():
        with monkeypatch.context() as env:
            env.setenv("APP_ENV", "development")
            for role in ("admin", "manager", "staff"):
                env.setenv(f"MEDICINEMAP_DEMO_{role.upper()}_PASSWORD", secrets.token_urlsafe(32))
            seed(db)
        staff = account(db, "stockstaff")
        manager = account(db, "stockmanager")
        for branch_id, user, role in (
            (b, staff, "staff"),
            (b, manager, "manager"),
            (d, manager, "manager"),
        ):
            db.add(BranchMembership(user_id=user[0], branch_id=branch_id, role=role))
        today: date = db.execute(
            text("SELECT (now() AT TIME ZONE 'Asia/Manila')::date")
        ).scalar_one()
    path = f"/api/v1/pharmacy/branches/{b}"
    dest = f"/api/v1/pharmacy/branches/{d}"
    with TestClient(create_app(Settings(cors_origins=["http://testserver"]))) as c:

        def post(url: str, status: int = 200, base: str = path, **data: Any) -> Any:
            r = c.post(base + "/stock/" + url, json=data)
            assert r.status_code == status, (url, r.text)
            return r.json()

        def get(url: str, base: str = path) -> Any:
            r = c.get(base + url)
            assert r.status_code == 200, (url, r.text)
            return r.json()

        def product(product_id: str = pid, base: str = path) -> Any:
            return next(r for r in get("/reports", base) if r["product_id"] == product_id)

        def version(product_id: str = pid) -> dict[str, Any]:
            return dict(product_id=product_id, expected_version=product(product_id)["version"])

        def change(kind: str, n: int, **opts: Any) -> dict[str, Any]:
            return dict(**version(), kind=kind, amount=n, reason="test", **opts)

        login(c, manager)
        for branch, product_id in ((path, pid), (path, other), (dest, other)):
            existing = next(
                (r["version"] for r in get("/reports", branch) if r["product_id"] == product_id), 0
            )
            r = c.put(
                branch + "/reports/" + product_id,
                json=dict(
                    tracking_enabled=True,
                    quantity=0,
                    expected_version=existing,
                    low_stock_threshold=2,
                ),
            )
            assert r.status_code == 200, r.text
        post(
            "settings",
            **version(),
            unit="tablet",
            safety_stock=3,
            barcode="0012",
            factor=5,
            packaging="strip",
        )
        assert get("/reports?barcode=0012")[0]["product_id"] == pid
        for days in (30, 7):
            item = change(
                "delivery",
                1,
                barcode="0012",
                batch=dict(
                    lot=str(days), received_on=str(today), expiry=str(today + timedelta(days=days))
                ),
            )
            post("adjust", items=[item])
            post("adjust", 409, items=[item])
        assert product()["quantity"] == 10
        excel = write_excel([HEADERS, [pid, "true", "", "100", "1"]])
        preview = c.post(path + "/imports/preview", headers={"Content-Type": MIME}, content=excel)
        assert preview.status_code == 200 and preview.json()["errors"][0]["row"] == 2
        assert not preview.json()["id"]
        assert (
            c.put(
                path + "/reports/" + pid,
                json=dict(
                    expected_version=product()["version"], tracking_enabled=True, quantity=100
                ),
            ).status_code
            == 409
        )
        post("adjust", 409, items=[change("outgoing", 11)])
        assert product()["quantity"] == 10
        post("adjust", items=[change("outgoing", 6)])
        lots = get("/stock/reports/batches")
        assert [lot["remaining"] for lot in lots] == [0, 4]
        post("batches/" + lots[1]["id"], **version(), state="quarantined", reason="Hold")
        assert product()["status"] == "OUT_OF_STOCK"
        post("batches/" + lots[1]["id"], **version(), state="active", reason="Release")
        assert product()["quantity"] == 4
        movement = next(r for r in get("/stock/reports/movements") if r["kind"] == "outgoing")
        post("reverse/" + movement["id"], reason="mistake", expected_version=product()["version"])
        assert product()["quantity"] == 5
        with migrated.begin() as conn:
            conn.execute(
                text("UPDATE stock_batches SET expiry=:today WHERE id=:id"),
                dict(today=today, id=lots[1]["id"]),
            )
            assert (
                conn.scalar(
                    text(
                        "SELECT availability FROM public_inventory WHERE product_id=(SELECT public_id FROM medicine_catalog WHERE id=:p) AND branch_id=(SELECT public_id FROM pharmacy_branches WHERE id=:b)"
                    ),
                    dict(p=pid, b=b),
                )
                == "out_of_stock"
            )
        assert product()["quantity"] == 0
        post("adjust", items=[change("expired", 5, batch_id=lots[1]["id"])])
        s = post(
            "suppliers",
            name="Fictional supplier",
            contact="Test",
            lead_days=4,
            active=True,
            products=[other],
        )
        doc = str(uuid4())
        post(
            "documents",
            kind="order",
            id=doc,
            supplier_id=s["id"],
            expected=str(today),
            items=[dict(**version(other), quantity=9)],
        )
        login(c, staff)
        post("documents/" + doc, 403, id=str(uuid4()), action="approve")
        login(c, manager)
        post("documents/" + doc, id=str(uuid4()), action="approve")
        line = get("/stock/documents?kind=order")[0]["items"][0]["id"]
        receipt = dict(
            id=str(uuid4()), action="receive", line_id=line, quantity=4, expected_received=0
        )
        post("documents/" + doc, **receipt)
        post("documents/" + doc, 409, **receipt)
        post("documents/" + doc, **dict(receipt, id=str(uuid4()), quantity=5, expected_received=4))
        assert product(other)["quantity"] == 9
        count = str(uuid4())
        post("documents", kind="count", id=count, items=[])
        post(
            "documents/" + count,
            id=str(uuid4()),
            action="count",
            item=dict(**version(other), quantity=8),
        )
        post("documents/" + count, id=str(uuid4()), action="approve")
        assert product(other)["quantity"] == 8
        transfer = str(uuid4())
        post(
            "documents",
            kind="transfer",
            id=transfer,
            destination=str(d),
            items=[dict(**version(other), quantity=3)],
        )
        for action in ("approve", "dispatch"):
            post("documents/" + transfer, id=str(uuid4()), action=action)
        assert product(other)["quantity"] == 5 and product(other, dest)["quantity"] == 0
        received_doc = get("/stock/documents?kind=transfer", dest)[0]
        assert received_doc["items"][0]["snapshot"] is None
        assert "email" not in received_doc
        assert get("/stock/reports/transfers", dest)[0]["snapshot"] is None
        line = received_doc["items"][0]["id"]
        incoming = dict(
            action="receive", line_id=line, quantity=2, expected_received=0, reason="Short"
        )
        post("documents/" + transfer, 409, id=str(uuid4()), **incoming)
        post("documents/" + transfer, base=dest, id=str(uuid4()), **incoming)
        post("documents/" + transfer, 409, base=dest, id=str(uuid4()), **incoming)
        assert product(other, dest)["quantity"] == 2
        assert get("/stock/summary")["discrepancies"] == 1
        for report in (
            "inventory",
            "reorder",
            "fast",
            "slow",
            "low",
            "stockouts",
            "period",
            "freshness",
            "losses",
            "discrepancies",
            "deliveries",
            "orders",
            "transfers",
            "counts",
        ):
            get("/stock/reports/" + report)
        for extension in ("csv", "xlsx"):
            assert c.get(path + "/stock/reports/movements?format=" + extension).status_code == 200
        post("permissions/" + str(staff[0]), can_adjust=False)
        login(c, staff)
        post("adjust", 403, items=[change("add", 1)])
        post("permissions/" + str(staff[0]), 403, can_adjust=True)
        assert c.get(dest + "/stock/summary").status_code == 404
        assert (
            c.put(
                path + "/reports/" + other,
                json=dict(
                    expected_version=product(other)["version"], tracking_enabled=True, quantity=8
                ),
            ).status_code
            == 403
        )
        with pytest.raises(DBAPIError), migrated.begin() as conn:
            conn.execute(text("DELETE FROM stock_movements"))
        with pytest.raises(DBAPIError):
            command.downgrade(Config(str(CONFIG)), "0012_customer")


@pytest.mark.integration
@pytest.mark.skipif(os.getenv("RUN_POSTGIS_TESTS") != "1", reason="requires PostGIS")
def test_legacy_inventory_survives_upgrade(
    migrated: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    with Session(migrated) as db, db.begin(), monkeypatch.context() as env:
        env.setenv("APP_ENV", "development")
        for role in ("admin", "manager", "staff"):
            env.setenv(f"MEDICINEMAP_DEMO_{role.upper()}_PASSWORD", secrets.token_urlsafe(32))
        seed(db)
    config = Config(str(CONFIG))
    command.downgrade(config, "0012_customer")
    statement = text(
        "SELECT id,reported_at,tracking_enabled,quantity,availability,version FROM branch_inventory ORDER BY id"
    )
    with migrated.connect() as conn:
        before = conn.execute(statement).all()
        history = conn.scalar(text("SELECT count(*) FROM inventory_history"))
    command.upgrade(config, "head")
    with migrated.connect() as conn:
        assert len(before) == 25 and before == conn.execute(statement).all()
        assert conn.scalar(text("SELECT count(*) FROM inventory_history")) == history
        assert not conn.scalar(text("SELECT count(*) FROM stock_batches"))
        assert not conn.scalar(text("SELECT count(*) FROM stock_movements"))
