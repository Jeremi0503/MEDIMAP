"""Branch import receipts and structured correction categories."""

from alembic import op

revision = "0009_productivity"
down_revision = "0008_report_triage"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for reason in ("incorrect_hours", "incorrect_contact", "incorrect_location", "other_accuracy"):
        op.execute(f"ALTER TYPE accuracy_issue ADD VALUE IF NOT EXISTS '{reason}'")
    op.execute("""CREATE TABLE inventory_imports (
       id uuid PRIMARY KEY DEFAULT gen_random_uuid(), branch_id uuid NOT NULL REFERENCES pharmacy_branches(id),
       actor_id uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
       digest varchar(64) NOT NULL, row_count integer NOT NULL CHECK(row_count between 1 and 500),
       created_count integer NOT NULL, applied_at timestamptz)""")
    op.execute(
        "CREATE INDEX ix_inventory_import_branch ON inventory_imports(branch_id,created_at DESC)"
    )


def downgrade() -> None:
    op.execute(
        """DO $$ BEGIN IF EXISTS(SELECT FROM inventory_imports) OR EXISTS(
        SELECT FROM accuracy_reports WHERE issue::text NOT IN ('availability_incorrect','details_incorrect'))
        THEN RAISE EXCEPTION 'Preserve import and report history before downgrade'; END IF; END $$"""
    )
    op.execute("DROP TABLE inventory_imports")
