"""Permit branch details reports independently of inventory."""

from alembic import op

revision = "0007_branch_corrections"
down_revision = "0006_discovery"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE accuracy_reports ADD branch_id uuid REFERENCES pharmacy_branches(id) ON DELETE RESTRICT, ALTER inventory_id DROP NOT NULL, ADD CONSTRAINT accuracy_target CHECK (num_nonnulls(inventory_id,branch_id)=1)"
    )


def downgrade() -> None:
    op.execute(
        "ALTER TABLE accuracy_reports ALTER inventory_id SET NOT NULL,DROP CONSTRAINT accuracy_target,DROP branch_id"
    )
