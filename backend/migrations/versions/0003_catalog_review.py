"""Catalog review metadata and spelling search."""

from alembic import op

revision = "0003_catalog_review"
down_revision = "0002_core_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public")
    op.execute("""ALTER TABLE medicine_catalog
        ADD revision integer NOT NULL DEFAULT 1, ADD active_ingredients varchar(500), ADD classification varchar(100),
        ADD manufacturer varchar(160), ADD regulatory_reference varchar(200),
        ADD reviewed_at timestamptz, ADD reviewer_id uuid REFERENCES users(id) ON DELETE RESTRICT,
        ADD archived_at timestamptz""")
    op.execute("ALTER TABLE audit_logs ADD reason varchar(500)")
    # Legacy approvals have no attributable review. Preserve identities and inventory.
    op.execute(
        "UPDATE medicine_catalog SET approval='draft', listed=false WHERE approval='approved'"
    )
    for table, column in (
        ("medicine_catalog", "generic_name"),
        ("medicine_catalog", "brand_name"),
        ("medicine_aliases", "alias"),
    ):
        op.execute(f"CREATE INDEX ix_trgm_{column} ON {table} USING gin ({column} gin_trgm_ops)")


def downgrade() -> None:
    for column in ("generic_name", "brand_name", "alias"):
        op.execute(f"DROP INDEX ix_trgm_{column}")
    op.execute("ALTER TABLE audit_logs DROP reason")
    op.execute("""ALTER TABLE medicine_catalog DROP revision, DROP active_ingredients, DROP classification,
        DROP manufacturer, DROP regulatory_reference, DROP reviewed_at, DROP reviewer_id, DROP archived_at""")
