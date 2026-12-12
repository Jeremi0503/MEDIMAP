from alembic import context
from sqlalchemy.dialects.postgresql.base import PGDialect

from app.core.config import Settings
from app.db.database import Base, make_engine
from app.db.models import GeographyPoint

database_url = Settings().database_url
if database_url is None:
    raise RuntimeError("Set POSTGRES_PASSWORD before running database migrations.")

if context.is_offline_mode():
    context.configure(url=database_url, target_metadata=Base.metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    engine = make_engine(database_url)
    try:
        with engine.connect() as connection:
            dialect = connection.dialect
            assert isinstance(dialect, PGDialect)
            dialect.ischema_names = {**dialect.ischema_names, "geography": GeographyPoint}
            context.configure(
                connection=connection,
                target_metadata=Base.metadata,
                include_name=lambda name, kind, parents: (
                    kind != "table" or name in Base.metadata.tables
                ),
            )
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()
