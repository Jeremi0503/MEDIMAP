from collections.abc import Iterator
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, inspect

from app.core.config import Settings
from app.db.database import make_engine

CONFIG = Path(__file__).resolve().parents[2] / "backend/alembic.ini"


@pytest.fixture
def migrated(monkeypatch: pytest.MonkeyPatch) -> Iterator[Engine]:
    settings = Settings()
    assert settings.app_env == "test" and settings.postgres_db == "medicinemap_test"
    url = settings.database_url
    assert url is not None
    name = "medicinemap_schema_" + uuid4().hex
    admin = create_engine(url, isolation_level="AUTOCOMMIT")
    engine = make_engine(url.set(database=name))
    try:
        with admin.connect() as conn:
            conn.exec_driver_sql(f"CREATE DATABASE {name}")
        monkeypatch.setenv("POSTGRES_DB", name)
        config = Config(str(CONFIG))
        command.upgrade(config, "head")
        command.downgrade(config, "0001_enable_postgis")
        assert "users" not in inspect(engine).get_table_names()
        command.upgrade(config, "head")
        yield engine
    finally:
        engine.dispose()
        with admin.connect() as conn:
            conn.exec_driver_sql(f"DROP DATABASE IF EXISTS {name}")
        admin.dispose()
