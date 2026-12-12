import os

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.core.config import Settings
from app.main import create_app


def test_health_and_readiness_without_database() -> None:
    settings = Settings(_env_file=None, app_env="test", postgres_password=None)

    with TestClient(create_app(settings)) as client:
        health = client.get("/api/v1/health")
        readiness = client.get("/api/v1/ready")

    assert health.status_code == 200
    assert health.json() == {"status": "ok"}
    assert readiness.status_code == 503
    assert readiness.json() == {"status": "unavailable"}
    assert health.headers["cache-control"] == readiness.headers["cache-control"] == "no-store"


def test_development_cors_and_docs() -> None:
    settings = Settings(
        _env_file=None, app_env="development", cors_origins=None, postgres_password=None
    )

    with TestClient(create_app(settings)) as client:
        allowed = client.get("/api/v1/health", headers={"Origin": "http://localhost:5173"})
        denied = client.get("/api/v1/health", headers={"Origin": "https://example.invalid"})
        docs = client.get("/docs")

    assert allowed.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "access-control-allow-origin" not in denied.headers
    assert docs.status_code == 200


def test_production_disables_default_cors_and_docs() -> None:
    settings = Settings(
        _env_file=None,
        app_env="production",
        cors_origins=["https://example.invalid"],
        postgres_password=SecretStr("test-only"),
    )

    with TestClient(create_app(settings)) as client:
        health = client.get("/api/v1/health", headers={"Origin": "http://localhost:5173"})
        assert "access-control-allow-origin" not in health.headers
        assert client.get("/docs").status_code == 404
        assert client.get("/openapi.json").status_code == 404


def test_database_configuration_preserves_special_characters() -> None:
    password = "test@password:%"
    settings = Settings(_env_file=None, postgres_password=SecretStr(password))

    url = settings.database_url
    assert url is not None
    assert url.password == password
    assert password not in str(url)


@pytest.mark.integration
@pytest.mark.skipif(os.getenv("RUN_POSTGIS_TESTS") != "1", reason="requires an isolated PostGIS DB")
def test_readiness_with_postgis() -> None:
    settings = Settings()
    assert settings.app_env == "test"
    assert settings.postgres_db == "medicinemap_test"

    with TestClient(create_app(settings)) as client:
        readiness = client.get("/api/v1/ready")

    assert readiness.status_code == 200
    assert readiness.json() == {"status": "ready"}
