from sqlalchemy import URL, create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass


def make_engine(url: URL, freshness_hours: int = 24) -> Engine:
    return create_engine(
        url,
        hide_parameters=True,
        pool_pre_ping=True,
        pool_timeout=3,
        connect_args={
            "connect_timeout": 3,
            "options": f"-c timezone=UTC -c medicinemap.freshness_hours={int(freshness_hours)}",
        },
    )


PILOT_REVISION = "0014_control"


def postgis_is_ready(engine: Engine | None, *, pilot: bool = False) -> bool:
    if engine is None:
        return False
    try:
        with engine.connect() as connection:
            connection.execute(text("SET LOCAL statement_timeout = '3s'"))
            if pilot:
                return bool(
                    connection.scalar(
                        text("""
                    SELECT current_setting('server_version_num')::int / 10000 = 18
                       AND split_part(public.postgis_lib_version(), '.', 1) = '3'
                       AND EXISTS (SELECT FROM pg_extension WHERE extname='pg_trgm')
                       AND (SELECT version_num FROM alembic_version) = :head
                       AND current_user = 'mm_app'
                       AND has_table_privilege(current_user, 'branch_inventory', 'UPDATE')
                       AND has_table_privilege(current_user,'platform_policies','UPDATE')
                       AND has_table_privilege(current_user,'branch_codes','SELECT')
                       AND has_table_privilege(current_user,'product_history','INSERT')
                       AND NOT has_table_privilege(current_user,'product_history','UPDATE')
                       AND NOT has_schema_privilege(current_user, 'public', 'CREATE')
                """),
                        {"head": PILOT_REVISION},
                    )
                )
            return bool(connection.execute(text("SELECT public.postgis_version()")).scalar_one())
    except SQLAlchemyError:
        return False
