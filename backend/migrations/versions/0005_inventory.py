"""Versioned branch observations and configurable freshness."""

from alembic import op

revision = "0005_inventory"
down_revision = "0004_pharmacy_review"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for label in ("low_stock", "unconfirmed"):
        op.execute(f"ALTER TYPE availability_state ADD VALUE IF NOT EXISTS '{label}'")
    for table in ("branch_inventory", "inventory_history"):
        version = "integer NOT NULL DEFAULT 1" if table == "branch_inventory" else "integer"
        op.execute(f"""ALTER TABLE {table} ADD version {version}, ADD tracking_enabled boolean NOT NULL DEFAULT false,
          ADD update_source varchar(32) NOT NULL DEFAULT 'legacy', ALTER reported_at DROP NOT NULL""")
    op.execute("""CREATE FUNCTION inventory_status(observed text, confirmed timestamptz, as_of timestamptz)
        RETURNS text LANGUAGE sql STABLE AS $$
        SELECT CASE WHEN confirmed IS NULL OR as_of >= confirmed + make_interval(hours =>
        coalesce(nullif(current_setting('medicinemap.freshness_hours',true),''),'24')::integer)
        THEN 'unconfirmed' ELSE observed END $$""")
    op.execute("""CREATE OR REPLACE VIEW public_inventory AS
SELECT b.id AS branch_id, m.public_id AS product_id, i.reported_at,
 inventory_status(i.availability::text,i.reported_at,statement_timestamp()) AS availability, b.is_demo AS is_demo
FROM branch_inventory i JOIN pharmacy_branches branch ON branch.id=i.branch_id
JOIN public_pharmacy_branches b ON b.id=branch.public_id
JOIN medicine_catalog m ON m.id=i.product_id
WHERE m.approval='approved' AND m.listed AND m.is_demo=b.is_demo""")
    op.execute("""CREATE FUNCTION inventory_next_version() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN NEW.version=OLD.version+1; RETURN NEW; END $$""")
    op.execute(
        "CREATE TRIGGER inventory_version BEFORE UPDATE ON branch_inventory FOR EACH ROW EXECUTE FUNCTION inventory_next_version()"
    )
    op.execute("""CREATE OR REPLACE FUNCTION record_inventory_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (NEW.id, NEW.branch_id, NEW.product_id) IS DISTINCT FROM
           (OLD.id, OLD.branch_id, OLD.product_id) THEN
            RAISE EXCEPTION 'Inventory identity is immutable';
        END IF;
    END IF;
    INSERT INTO inventory_history
        (inventory_id, quantity, low_stock_threshold, availability, reporter_id, reported_at, tracking_enabled, update_source, version)
    VALUES (NEW.id, NEW.quantity, NEW.low_stock_threshold, NEW.availability, NEW.reporter_id, NEW.reported_at, NEW.tracking_enabled, NEW.update_source, NEW.version);
    INSERT INTO audit_logs (actor_id, action, resource_type, resource_id)
    VALUES (NEW.reporter_id, 'inventory.' || NEW.update_source, 'branch_inventory', NEW.id);
    RETURN NEW;
END $$""")


def downgrade() -> None:
    # Do not discard observations the older schema cannot represent.
    op.execute("""DO $$ BEGIN IF EXISTS (SELECT 1 FROM inventory_history WHERE version IS NOT NULL)
        OR EXISTS (SELECT 1 FROM branch_inventory WHERE reported_at IS NULL)
        THEN RAISE EXCEPTION 'Archive versioned inventory before downgrading'; END IF; END $$""")
    op.execute("""CREATE OR REPLACE VIEW public_inventory AS
SELECT b.id AS branch_id, m.public_id AS product_id, i.reported_at,
 CASE WHEN statement_timestamp() >= i.reported_at + interval '24 hours' THEN 'unconfirmed' ELSE i.availability::text END AS availability, b.is_demo AS is_demo
FROM branch_inventory i JOIN pharmacy_branches branch ON branch.id=i.branch_id
JOIN public_pharmacy_branches b ON b.id=branch.public_id
JOIN medicine_catalog m ON m.id=i.product_id
WHERE m.approval='approved' AND m.listed AND m.is_demo=b.is_demo""")
    op.execute("DROP FUNCTION inventory_status(text,timestamptz,timestamptz)")
    op.execute("DROP TRIGGER inventory_version ON branch_inventory")
    op.execute("DROP FUNCTION inventory_next_version()")
    op.execute("""CREATE OR REPLACE FUNCTION record_inventory_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (NEW.id, NEW.branch_id, NEW.product_id) IS DISTINCT FROM
           (OLD.id, OLD.branch_id, OLD.product_id) THEN
            RAISE EXCEPTION 'Inventory identity is immutable';
        END IF;
    END IF;
    INSERT INTO inventory_history
        (inventory_id, quantity, low_stock_threshold, availability, reporter_id, reported_at)
    VALUES (NEW.id, NEW.quantity, NEW.low_stock_threshold, NEW.availability, NEW.reporter_id, NEW.reported_at);
    INSERT INTO audit_logs (actor_id, action, resource_type, resource_id)
    VALUES (NEW.reporter_id, 'inventory.recorded', 'branch_inventory', NEW.id);
    RETURN NEW;
END $$""")
    for table in ("branch_inventory", "inventory_history"):
        op.execute(
            f"ALTER TABLE {table} DROP version,DROP update_source,DROP tracking_enabled,ALTER reported_at SET NOT NULL"
        )
