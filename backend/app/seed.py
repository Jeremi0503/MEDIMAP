"""Explicit development fixture loader. Run with python -m app.seed."""

import os
from datetime import UTC, datetime, timedelta
from uuid import NAMESPACE_URL, UUID, uuid5

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.passwords import hash_password
from app.db.database import make_engine
from app.db.models import (
    BranchInventory,
    BranchMembership,
    MedicineProduct,
    Pharmacy,
    PharmacyBranch,
    PharmacyVerification,
    User,
)


def demo_id(label: str) -> UUID:
    return uuid5(NAMESPACE_URL, f"https://medicinemap.invalid/demo/{label}")


def credential(role: str) -> str:
    value = os.environ.get(f"MEDICINEMAP_DEMO_{role.upper()}_PASSWORD", "")
    if len(value) < 16:
        raise ValueError(f"Set a development {role} password of at least 16 characters.")
    return hash_password(value)


def seed(session: Session) -> None:
    if os.environ.get("APP_ENV") != "development":
        raise ValueError("Explicit APP_ENV=development is required.")
    session.execute(text("SELECT pg_advisory_xact_lock(20911703)"))
    if session.get(Pharmacy, demo_id("organization")) is not None:
        return
    for role in ("staff", "manager", "admin"):
        session.add(
            User(
                id=demo_id(role),
                email=f"{role}@demo.invalid",
                password_hash=credential(role),
                is_admin=role == "admin",
                is_demo=True,
            )
        )
    org = Pharmacy(
        id=demo_id("organization"),
        name="Demo Lantern Pharmacy Group",
        verification_state="verified",
        is_demo=True,
        representative="Demo Representative",
        contact_email="office@demo.invalid",
        contact_number="0000000000",
        license_reference="DEMO-ORG",
    )
    session.add(org)
    session.flush()
    now = datetime.now(UTC)
    deadline = now + timedelta(days=Settings().verification_valid_days)
    org.reviewed_by, org.reviewed_at, org.revalidate_at = (
        demo_id("admin"),
        now,
        deadline,
    )
    org.decision_reason = "Fictional demonstration organization"
    for index in range(25):
        session.add(
            MedicineProduct(
                id=demo_id(f"product-{index}"),
                generic_name=f"Demo Fictional Product {index + 1:02}",
                strength="Demo strength",
                dosage_form="Demo form",
                active_ingredients="Fictional demo ingredient",
                classification="Demonstration",
                reviewer_id=demo_id("admin"),
                reviewed_at=now,
                approval="approved",
                listed=True,
                is_demo=True,
            )
        )
    session.flush()
    session.add(
        PharmacyVerification(
            pharmacy_id=org.id,
            reviewer_id=demo_id("admin"),
            decision="verified",
            reason="Fictional demonstration organization",
            license_reference=org.license_reference,
            revalidate_at=org.revalidate_at,
        )
    )
    for index, name in enumerate(("Lantern", "Kite", "Pebble", "Ribbon", "Willow")):
        branch = PharmacyBranch(
            id=demo_id(f"branch-{index}"),
            pharmacy_id=org.id,
            name=f"Demo {name} Branch",
            address=f"{index + 1} Fictional Lane",
            location=f"SRID=4326;POINT({121 + index / 100} 14.6)",
            verification_state="verified",
            license_reference=f"DEMO-BRANCH-{index}",
            reviewed_by=demo_id("admin"),
            reviewed_at=now,
            revalidate_at=deadline,
            decision_reason="Fictional demonstration branch",
        )
        session.add(branch)
        session.flush()
        session.add(
            PharmacyVerification(
                pharmacy_id=org.id,
                branch_id=branch.id,
                reviewer_id=demo_id("admin"),
                decision="verified",
                reason="Fictional demonstration branch",
                license_reference=branch.license_reference,
                revalidate_at=branch.revalidate_at,
            )
        )
        session.add(
            BranchMembership(user_id=demo_id("manager"), branch_id=branch.id, role="manager")
        )
        if index < 2:
            session.add(
                BranchMembership(user_id=demo_id("staff"), branch_id=branch.id, role="staff")
            )
        for product in range(5):
            quantity = (0, 2, 10, 20, 0)[product]
            session.add(
                BranchInventory(
                    branch_id=branch.id,
                    product_id=demo_id(f"product-{5 * index + product}"),
                    quantity=quantity,
                    low_stock_threshold=3,
                    availability="available" if quantity else "out_of_stock",
                    reporter_id=demo_id("manager"),
                    reported_at=now - timedelta(hours=30 if product >= 3 else 1),
                )
            )


def main() -> None:
    config = Settings()
    if config.app_env != "development" or os.environ.get("APP_ENV") != "development":
        raise SystemExit("Explicit APP_ENV=development is required.")
    url = config.database_url
    if url is None:
        raise SystemExit("Configure the development database first.")
    engine = make_engine(url)
    try:
        with Session(engine) as session, session.begin():
            seed(session)
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
