"""Apply the complete reviewed-catalog predicate in the legacy inventory view."""

from alembic import op

revision = "0010_catalog_visibility"
down_revision = "0009_productivity"
branch_labels = None
depends_on = None

VIEW = """CREATE OR REPLACE VIEW public_inventory AS
 SELECT b.id AS branch_id,m.public_id AS product_id,i.reported_at,
 inventory_status(i.availability::text,i.reported_at,statement_timestamp()) AS availability,
 b.is_demo AS is_demo FROM branch_inventory i JOIN pharmacy_branches branch ON branch.id=i.branch_id
 JOIN public_pharmacy_branches b ON b.id=branch.public_id
 JOIN medicine_catalog m ON m.id=i.product_id
 WHERE m.approval='approved' AND m.listed AND m.is_demo=b.is_demo"""


def upgrade() -> None:
    op.execute(
        VIEW
        + " AND m.archived_at IS NULL AND m.reviewed_at IS NOT NULL AND m.reviewer_id IS NOT NULL"
    )


def downgrade() -> None:
    op.execute(VIEW)
