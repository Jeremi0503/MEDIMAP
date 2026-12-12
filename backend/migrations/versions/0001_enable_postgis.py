"""Enable PostGIS in the application database."""

from alembic import op

revision = "0001_enable_postgis"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA public")


def downgrade() -> None:
    # The database image or another application can own this shared extension.
    pass
