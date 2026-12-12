import hashlib
import os
import secrets
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select, text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.models import AuditLog, AuthSession, User
from app.main import create_app
from app.seed import demo_id, seed

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("RUN_POSTGIS_TESTS") != "1", reason="requires PostGIS"),
]

HOURS = [{"weekday": 0, "opens_at": "08:00", "closes_at": "17:00"}]
BRANCH = {
    "name": "Fictional Lantern",
    "address": "11 Example Street, Fictional City, Example Province",
    "license_reference": "EXAMPLE-BRANCH",
    "longitude": 121.1,
    "latitude": 14.6,
    "hours": HOURS,
}
REG = {
    "name": "Fictional Organization",
    "representative": "Example Representative",
    "contact_email": "rep@example.invalid",
    "contact_number": "+63 00000000",
    "license_reference": "EXAMPLE-ORG",
    "branches": [BRANCH],
}


def account(db: Session, role: str) -> tuple[UUID, str, str]:
    token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    user = User(email=f"{role}@example.invalid", is_admin=role == "admin")
    db.add(user)
    db.flush()
    db.add(
        AuthSession(
            user_id=user.id,
            token_digest=hashlib.sha256(token.encode()).hexdigest(),
            csrf_digest=hashlib.sha256(csrf.encode()).hexdigest(),
            expires_at=datetime.now(UTC) + timedelta(hours=1),
        )
    )
    return user.id, token, csrf


def login(client: TestClient, credentials: tuple[UUID, str, str]) -> None:
    client.cookies.set("medicinemap_session", credentials[1])
    client.headers.update({"Origin": "http://testserver", "X-CSRF-Token": credentials[2]})


def test_onboarding(migrated: Engine) -> None:
    with Session(migrated) as db, db.begin():
        admin = account(db, "admin")
        manager = account(db, "manager")
        staff = account(db, "staff")
    with TestClient(
        create_app(Settings(cors_origins=["http://testserver"], verification_valid_days=7))
    ) as c:
        root = "/api/v1"
        register = root + "/pharmacy/registrations"
        directory = root + "/public/branches"
        assert c.post(register, json={**REG, "verification_state": "verified"}).status_code == 422
        response = c.post(register, json=REG)
        assert response.status_code == 201, response.text
        receipt = response.json()
        org = root + "/admin/organizations/" + receipt["organization_id"]
        bid: str = receipt["branch_ids"][0]
        branch = root + "/admin/branches/" + bid
        private = root + "/pharmacy/branches/" + bid

        def visible() -> bool:
            return bool(c.get(directory).json()["items"])

        def review(path: str, status: str, version: int) -> int:
            return c.patch(
                path + "/verification",
                json={
                    "status": status,
                    "reason": "Internal manual review fixture",
                    "expected_revision": version,
                },
            ).status_code

        assert not visible()
        assert review(org, "under_review", 1) == 401
        login(c, manager)
        assert c.get(private).status_code == 404
        assert review(org, "under_review", 1) == 403
        login(c, admin)
        assert review(org, "verified", 1) == 409
        assert review(branch, "under_review", 1) == 200
        assert review(branch, "verified", 2) == 409
        assert review(org, "under_review", 1) == 200
        assert review(org, "rejected", 2) == 200
        assert review(org, "under_review", 3) == 200
        assert (
            c.patch(
                org + "/verification",
                json={
                    "status": "verified",
                    "expected_revision": 4,
                    "reason": "Fixture",
                    "revalidate_at": (datetime.now(UTC) + timedelta(days=8)).isoformat(),
                },
            ).status_code
            == 422
        )
        assert review(org, "verified", 3) == 409
        assert review(org, "verified", 4) == 200
        assert not visible()
        assert review(branch, "verified", 2) == 200
        item = c.get(directory).json()["items"][0]
        assert set(item) == {"id", "name", "address", "latitude", "longitude", "phone", "is_demo"}
        assert c.get(directory + "/" + item["id"]).json() == item
        assert (
            c.patch(
                org + "/activation", json={"active": False, "reason": "Fixture pause"}
            ).status_code
            == 200
        )
        assert not visible()
        c.patch(org + "/activation", json={"active": True, "reason": "Resume"})
        assert visible()
        assert review(branch, "suspended", 3) == 200
        assert not visible()
        assert review(branch, "under_review", 4) == 200
        assert review(branch, "verified", 5) == 200
        with migrated.begin() as conn:
            conn.execute(
                text(
                    "UPDATE pharmacy_branches SET revalidate_at=statement_timestamp() WHERE id=:id"
                ),
                {"id": bid},
            )
        assert not visible()
        assert c.get(private).json()["status"] == "expired"
        assert review(branch, "expired", 6) == 200
        assert review(branch, "under_review", 7) == 200
        assert review(branch, "verified", 8) == 200
        with migrated.begin() as conn:
            conn.execute(
                text("UPDATE pharmacies SET revalidate_at=statement_timestamp() WHERE id=:id"),
                {"id": receipt["organization_id"]},
            )
        assert not visible()
        assert c.get(directory + "/" + item["id"]).status_code == 404
        history = c.get(org + "/verification-history").json()["items"]
        assert any(
            h["decision"] == "rejected" and h["license_reference"] == "EXAMPLE-ORG" for h in history
        )
        assert any(
            h["decision"] == "verified" and h["revalidate_at"] and h["reviewer_id"] == str(admin[0])
            for h in history
        )

        def member(uid: UUID) -> str:
            return private + "/members/" + str(uid)

        assert (
            c.put(member(manager[0]), json={"role": "manager", "reason": "Assigned"}).status_code
            == 204
        )
        login(c, manager)
        assert (
            c.put(member(staff[0]), json={"role": "manager", "reason": "Assigned"}).status_code
            == 403
        )
        assert (
            c.put(member(staff[0]), json={"role": "staff", "reason": "Assigned"}).status_code == 204
        )
        assert len(c.get(private + "/members").json()["items"]) == 2
        assert c.put(private + "/hours", json={"hours": HOURS * 2}).status_code == 422
        assert c.put(private + "/hours", json={"hours": HOURS}).status_code == 204
        assert len(c.get(private).json()["hours"]) == 1
        second = c.post(register, json=REG).json()
        assert (
            c.post(
                root + "/pharmacy/organizations/" + second["organization_id"] + "/branches",
                json=BRANCH,
            ).status_code
            == 404
        )
        assert c.get(root + "/pharmacy/branches/" + second["branch_ids"][0]).status_code == 404
        new = c.post(
            root + "/pharmacy/organizations/" + receipt["organization_id"] + "/branches",
            json=BRANCH,
        )
        assert new.status_code == 201 and new.json()["status"] == "pending"
        edit = {k: v for k, v in BRANCH.items() if k != "hours"}
        assert (
            c.put(private, json={**edit, "name": "Renamed example"}).json()["status"] == "pending"
        )
        login(c, staff)
        assert c.get(private).status_code == 200
        assert c.get(private + "/team").status_code == 403
        assert (
            c.patch(
                private + "/team/" + str(manager[0]), json={"active": False, "reason": "test"}
            ).status_code
            == 403
        )
        assert c.put(private, json=edit).status_code == 403
        login(c, manager)
        assert (
            c.delete(member(staff[0]), headers={"X-Change-Reason": "End assignment"}).status_code
            == 204
        )
        login(c, staff)
        assert c.get(private).status_code == 404
        assert c.get(private + "/overview").status_code == 404
        login(c, manager)
        staff_account = private + "/team/" + str(staff[0])
        login(c, admin)
        admin_account = root + "/admin/users/" + str(staff[0])
        assert c.patch(admin_account, json={"active": False}).status_code == 204
        login(c, manager)
        assert (
            c.patch(staff_account, json={"active": True, "reason": "Branch access"}).status_code
            == 403
        )
        login(c, admin)
        assert c.patch(admin_account, json={"active": True}).status_code == 204
        login(c, manager)
        assert (
            c.patch(
                staff_account, json={"active": False, "reason": "Temporary suspension"}
            ).status_code
            == 204
        )
        assert (
            c.patch(staff_account, json={"active": True, "reason": "Access restored"}).status_code
            == 204
        )
        assert (
            c.patch(
                private + "/team/" + str(admin[0]), json={"active": False, "reason": "Unauthorized"}
            ).status_code
            == 403
        )
        login(c, staff)
        assert c.get(root + "/pharmacy/workspaces").status_code == 401
    with Session(migrated) as db:
        actions = set(db.scalars(select(AuditLog.action)))
        assert {
            "organization.registered",
            "branch.registered",
            "membership.revoked",
            "verification.verified",
            "verification.rejected",
            "verification.suspended",
            "hours.replaced",
        } <= actions


def test_inventory_uses_same_verification_gate(
    migrated: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    for role in ("STAFF", "MANAGER", "ADMIN"):
        monkeypatch.setenv(f"MEDICINEMAP_DEMO_{role}_PASSWORD", secrets.token_urlsafe(32))
    with Session(migrated) as db, db.begin():
        seed(db)
    with migrated.begin() as conn:
        assert conn.scalar(text("SELECT count(*) FROM public_inventory")) == 25
        conn.execute(
            text("UPDATE pharmacy_branches SET revalidate_at=statement_timestamp() WHERE id=:id"),
            {"id": demo_id("branch-0")},
        )
        assert conn.scalar(text("SELECT count(*) FROM public_inventory")) == 20
        conn.execute(text("UPDATE pharmacies SET revalidate_at=statement_timestamp()"))
        assert conn.scalar(text("SELECT count(*) FROM public_inventory")) == 0
        assert conn.scalar(text("SELECT count(*) FROM public_pharmacy_branches")) == 0
