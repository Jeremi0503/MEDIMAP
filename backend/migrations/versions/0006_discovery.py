"""Overnight schedules and product-scoped branch discovery."""

from alembic import op

revision = "0006_discovery"
down_revision = "0005_inventory"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE business_hours DROP CONSTRAINT business_hours_check, ADD CONSTRAINT business_hours_check CHECK (weekday BETWEEN 0 AND 6 AND opens_at <> closes_at)"
    )
    op.execute("CREATE INDEX ix_inventory_product_branch ON branch_inventory(product_id,branch_id)")
    op.execute("""CREATE FUNCTION branch_interval_open(day_number int, opens time, closes time, local_now timestamp)
    RETURNS boolean LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT CASE WHEN opens < closes THEN
        day_number=extract(isodow from local_now)-1 AND local_now::time >= opens AND local_now::time < closes
    ELSE (day_number=extract(isodow from local_now)-1 AND local_now::time >= opens)
      OR ((day_number+1)%7=extract(isodow from local_now)-1 AND local_now::time < closes)
    END $$""")


def downgrade() -> None:
    op.execute(
        "ALTER TABLE business_hours DROP CONSTRAINT business_hours_check, ADD CONSTRAINT business_hours_check CHECK (weekday BETWEEN 0 AND 6 AND opens_at < closes_at)"
    )
    op.execute("DROP INDEX ix_inventory_product_branch")
    op.execute("DROP FUNCTION branch_interval_open(int,time,time,timestamp)")
