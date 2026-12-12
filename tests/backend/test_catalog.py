import hashlib
import os
import secrets
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.models import AuthSession, MedicineProduct, User
from app.main import create_app

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("RUN_POSTGIS_TESTS") != "1", reason="requires PostgreSQL"),
]


def test_catalog_lifecycle(migrated: Engine) -> None:
    token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    with Session(migrated) as db, db.begin():
        user = User(email="reviewer@example.invalid", is_admin=True)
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
    config = Settings(cors_origins=["http://testserver"])
    public = "/api/v1/public/products"
    admin = "/api/v1/admin/products"
    data = {
        "generic_name": "Fictional Nimbrel",
        "brand_name": "Example Pelori",
        "active_ingredients": "Fictional ingredient",
        "classification": "Example class",
        "strength": "Demo 1",
        "dosage_form": "Demo tablet",
        "manufacturer": "Fictional maker",
    }
    review = {
        "reason": "Synthetic fixture reviewed",
        "listed": True,
        "verified_optional_fields": True,
    }
    with TestClient(create_app(config)) as client:
        assert client.get(admin).status_code == 401
        client.cookies.set("medicinemap_session", token)
        assert client.post(admin, json=data).status_code == 403
        client.headers.update({"Origin": "http://testserver", "X-CSRF-Token": csrf})

        def search(q: str) -> list[dict[str, object]]:
            results: list[dict[str, object]] = client.get(public, params={"q": q}).json()["items"]
            return results

        created = client.post(admin, json=data)
        assert created.status_code == 201, created.text
        product = created.json()
        path = admin + "/" + product["id"]
        assert product["approval"] == "draft" and not search("Nimbrel")
        assert client.get(public + "/" + product["public_id"]).status_code == 404
        assert (
            client.post(admin, json={**data, "generic_name": " fictional NIMBREL "}).status_code
            == 409
        )
        for field, value in (("strength", "Demo 2"), ("dosage_form", "Demo liquid")):
            assert client.post(admin, json={**data, field: value}).status_code == 201
        assert client.post(admin, json={**data, "listed": True}).status_code == 422
        assert (
            client.put(path + "/aliases", json={"aliases": ["Example Skylark"]}).status_code == 200
        )
        assert (
            client.patch(
                path + "/approval", json={**review, "expected_revision": product["revision"]}
            ).status_code
            == 409
        )
        review["expected_revision"] = client.get(path).json()["revision"]
        assert (
            client.patch(
                path + "/approval", json={**review, "verified_optional_fields": False}
            ).status_code
            == 422
        )
        assert client.patch(path + "/approval", json={**review, "listed": False}).status_code == 200
        assert not search("Nimbrel")
        review["expected_revision"] = client.get(path).json()["revision"]
        approved = client.patch(path + "/approval", json=review)
        assert approved.status_code == 200 and approved.json()["reviewer_id"]
        for query in ("nIMbRel", "PELOR", "Demo 1", "tablet", "Nimbrel tablet", "skylark"):
            assert [r["id"] for r in search(query)] == [product["public_id"]]
        assert not search("%%")
        assert "reviewer_id" not in search("Nimbrel")[0]
        suggestion = client.get(public + "/suggestions", params={"q": "Example Skylarc"}).json()
        assert "Example Skylark" in suggestion["spelling_suggestions"]
        assert client.patch(path, json={"strength": "changed"}).status_code == 409
        assert (
            client.patch(path, json={"classification": "Revised class"}).json()["approval"]
            == "draft"
        )
        assert not search("Nimbrel")
        assert not client.get(public + "/suggestions", params={"q": "Example Skylarc"}).json()[
            "spelling_suggestions"
        ]
        review["expected_revision"] = client.get(path).json()["revision"]
        assert client.patch(path + "/approval", json=review).status_code == 200
        assert client.post(path + "/archive", json={"reason": "Fixture retired"}).status_code == 200
        assert not search("Nimbrel")
        assert client.patch(path + "/approval", json=review).status_code == 409
        assert len(client.get(admin, params={"archived": True}).json()["items"]) == 1
        assert client.get(admin, params={"page_size": 1}).json()["has_more"]
        demo = client.post(
            admin, params={"demo": True}, json={**data, "generic_name": "Demo Fictional Orchard"}
        ).json()
        assert (
            client.patch(
                admin + "/" + demo["id"] + "/approval",
                json={**review, "expected_revision": demo["revision"]},
            ).status_code
            == 200
        )
        assert not search("Orchard")
        assert client.get(public, params={"q": "Orchard", "demo": True}).json()["items"][0][
            "is_demo"
        ]
    with TestClient(create_app(config.model_copy(update={"app_env": "production"}))) as production:
        assert production.get(public, params={"q": "Orchard", "demo": True}).status_code == 404


def test_rank_and_page_public_names(migrated: Engine) -> None:
    with Session(migrated) as db, db.begin():
        reviewer = User(email="ranking@example.invalid", is_admin=True)
        db.add(reviewer)
        db.flush()
        for name in ("Synthetic Quill", "Synthetic Quill Extended", "Example Synthetic Quill"):
            db.add(
                MedicineProduct(
                    generic_name=name,
                    strength="Example strength",
                    dosage_form="Example form",
                    classification="Fixture",
                    active_ingredients="Fixture ingredient",
                    approval="approved",
                    listed=True,
                    reviewer_id=reviewer.id,
                    reviewed_at=datetime.now(UTC),
                )
            )
    with TestClient(create_app(Settings())) as client:
        pages = [
            client.get(
                "/api/v1/public/products",
                params={"q": "synthetic quill", "page_size": 1, "page": page},
            ).json()
            for page in (1, 2, 3)
        ]
        assert [page["items"][0]["generic_name"] for page in pages] == [
            "Synthetic Quill",
            "Synthetic Quill Extended",
            "Example Synthetic Quill",
        ]
        assert [page["has_more"] for page in pages] == [True, True, False]
