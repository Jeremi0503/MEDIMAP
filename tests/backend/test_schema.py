import os
import secrets

import pytest
from sqlalchemy import Engine, inspect, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.db.models import User
from app.seed import demo_id, seed

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("RUN_POSTGIS_TESTS") != "1", reason="requires isolated PostGIS"),
]


def test_schema_and_demo(migrated: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    with Session(migrated) as session, pytest.raises(ValueError, match="development"):
        seed(session)
    monkeypatch.setenv("APP_ENV", "development")
    for role in ("STAFF", "MANAGER", "ADMIN"):
        monkeypatch.setenv(f"MEDICINEMAP_DEMO_{role}_PASSWORD", secrets.token_urlsafe(32))
    with Session(migrated) as session, session.begin():
        seed(session)
        seed(session)
        staff = session.get(User, demo_id("staff"))
        assert staff is not None and len(staff.memberships) == 2
        assert len(staff.memberships[0].branch.pharmacy.branches) == 5
    with migrated.begin() as conn:
        for table, count in (
            ("pharmacies", 1),
            ("pharmacy_branches", 5),
            ("medicine_catalog", 25),
            ("branch_memberships", 7),
            ("inventory_history", 25),
            ("audit_logs", 25),
        ):
            assert conn.execute(text(f"SELECT count(*) FROM {table}")).scalar_one() == count
        assert set(
            conn.execute(text("SELECT DISTINCT availability FROM public_inventory")).scalars()
        ) == {"available", "out_of_stock", "unconfirmed"}
        assert "quantity" not in {
            col["name"] for col in inspect(conn).get_columns("public_inventory")
        }
        assert (
            conn.execute(
                text("SELECT ST_SRID(location::geometry) FROM pharmacy_branches LIMIT 1")
            ).scalar_one()
            == 4326
        )
        for statement in (
            "UPDATE branch_inventory SET quantity = -1",
            "UPDATE branch_inventory SET low_stock_threshold = -1",
            "UPDATE medicine_catalog SET approval='draft' WHERE listed",
            "INSERT INTO branch_inventory(branch_id,product_id,reporter_id,availability,reported_at) SELECT branch_id,product_id,reporter_id,availability,reported_at FROM branch_inventory LIMIT 1",
            "DELETE FROM users",
            "DELETE FROM inventory_history",
            "UPDATE audit_logs SET action='changed'",
        ):
            with pytest.raises(DBAPIError), conn.begin_nested():
                conn.execute(text(statement))
        conn.execute(text("UPDATE branch_inventory SET low_stock_threshold = 5"))
        assert conn.execute(text("SELECT count(*) FROM inventory_history")).scalar_one() == 50
        conn.execute(text("UPDATE pharmacies SET verification_state='suspended'"))
        assert conn.execute(text("SELECT count(*) FROM public_inventory")).scalar_one() == 0
