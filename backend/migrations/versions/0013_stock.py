"""Add private pharmacy operations without inferring any historical lot details."""

from alembic import op

revision = "0013_stock"
down_revision = "0012_customer"
branch_labels = None
depends_on = None

PUBLIC = """CREATE OR REPLACE VIEW public_inventory AS
 SELECT b.id AS branch_id,m.public_id AS product_id,i.reported_at,
 inventory_status(i.availability::text,i.reported_at,statement_timestamp()) AS availability,
 b.is_demo AS is_demo FROM branch_inventory i JOIN pharmacy_branches branch ON branch.id=i.branch_id
 JOIN public_pharmacy_branches b ON b.id=branch.public_id
 JOIN medicine_catalog m ON m.id=i.product_id
 WHERE m.approval='approved' AND m.listed AND m.is_demo=b.is_demo
 AND m.archived_at IS NULL AND m.reviewed_at IS NOT NULL AND m.reviewer_id IS NOT NULL"""


def upgrade() -> None:
    op.execute("""
    ALTER TABLE branch_memberships ADD can_adjust boolean NOT NULL DEFAULT true;
    ALTER TABLE branch_inventory ADD unit varchar(32), ADD safety_stock int NOT NULL DEFAULT 0 CHECK (safety_stock>=0),
    ADD UNIQUE (id,branch_id);
    CREATE TABLE suppliers (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), branch_id uuid NOT NULL REFERENCES pharmacy_branches,
        name varchar(140) NOT NULL, contact varchar(200) NOT NULL, lead_days int NOT NULL CHECK (lead_days BETWEEN 0 AND 365),
        active boolean NOT NULL DEFAULT true, UNIQUE(branch_id,name), UNIQUE(id,branch_id));
    CREATE TABLE supply_links (
        inventory_id uuid NOT NULL, supplier_id uuid NOT NULL, branch_id uuid NOT NULL,
        FOREIGN KEY(inventory_id,branch_id) REFERENCES branch_inventory(id,branch_id),
        FOREIGN KEY(supplier_id,branch_id) REFERENCES suppliers(id,branch_id),
        PRIMARY KEY(supplier_id,inventory_id));
    CREATE INDEX supply_inventory ON supply_links(inventory_id);
    CREATE TABLE stock_codes (
        branch_id uuid NOT NULL, barcode varchar(80) NOT NULL, inventory_id uuid NOT NULL,
        factor int NOT NULL CHECK (factor>0), packaging varchar(60) NOT NULL,
        FOREIGN KEY(inventory_id,branch_id) REFERENCES branch_inventory(id,branch_id),
        PRIMARY KEY(branch_id,barcode));
    CREATE INDEX code_inventory ON stock_codes(inventory_id);
    CREATE TABLE stock_batches (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), inventory_id uuid NOT NULL, branch_id uuid NOT NULL,
        lot varchar(80) NOT NULL, received int NOT NULL CHECK(received>0), remaining int NOT NULL CHECK(remaining>=0),
        manufactured date, expiry date NOT NULL, received_on date NOT NULL, supplier_id uuid,
        verified_unit_cost numeric(12,2) CHECK(verified_unit_cost>=0),
        state text NOT NULL DEFAULT 'active' CHECK(state IN ('active','damaged','quarantined','recalled','expired')),
        CHECK(manufactured<=received_on AND manufactured<expiry),
        FOREIGN KEY(inventory_id,branch_id) REFERENCES branch_inventory(id,branch_id),
        FOREIGN KEY(supplier_id,branch_id) REFERENCES suppliers(id,branch_id),
        UNIQUE(id,inventory_id));
    CREATE INDEX batch_fefo ON stock_batches(inventory_id,expiry,id);
    CREATE INDEX batch_alert ON stock_batches(branch_id,expiry) WHERE remaining>0;

    CREATE VIEW lot_balances AS SELECT b.*,
        expiry - (statement_timestamp() AT TIME ZONE 'Asia/Manila')::date days_left,
        CASE WHEN remaining=0 THEN 'depleted'
             WHEN expiry <= (statement_timestamp() AT TIME ZONE 'Asia/Manila')::date THEN 'expired'
             ELSE state END status FROM stock_batches b;
    CREATE VIEW stock_balances AS SELECT i.*, lots.batched,
        CASE WHEN lots.batched THEN lots.usable ELSE i.quantity END usable,
        lots.nearest, CASE WHEN NOT lots.batched THEN i.availability::text
        WHEN lots.usable=0 THEN 'out_of_stock' WHEN lots.usable<=i.low_stock_threshold THEN 'low_stock'
        ELSE 'available' END observed
        FROM branch_inventory i CROSS JOIN LATERAL (
            SELECT count(*)>0 batched,coalesce(sum(remaining) FILTER(WHERE status='active'),0) usable,
                min(expiry) FILTER(WHERE status='active') nearest
            FROM lot_balances l WHERE l.inventory_id=i.id
        ) lots;
    CREATE TABLE stock_movements (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), inventory_id uuid NOT NULL, branch_id uuid NOT NULL,
        batch_id uuid, actor_id uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        previous int, delta int, balance int, kind varchar(32) NOT NULL, reason varchar(200) NOT NULL,
        reference varchar(100), reversal_of uuid UNIQUE REFERENCES stock_movements,
        CHECK (previous>=0 AND balance>=0 AND previous::bigint+delta=balance),
        FOREIGN KEY(inventory_id,branch_id) REFERENCES branch_inventory(id,branch_id),
        FOREIGN KEY(batch_id,inventory_id) REFERENCES stock_batches(id,inventory_id));
    CREATE INDEX inventory_history_at ON inventory_history(inventory_id,created_at DESC,version DESC);
    CREATE INDEX inventory_history_version ON inventory_history(inventory_id,version);
    CREATE INDEX movement_feed ON stock_movements(branch_id,created_at DESC);
    CREATE INDEX movement_product ON stock_movements(inventory_id,created_at DESC);
    CREATE TRIGGER immutable_records BEFORE UPDATE OR DELETE OR TRUNCATE ON stock_movements
        FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change();
    CREATE FUNCTION record_stock_report() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.update_source IN ('manual','quantity','csv_import','bulk_reconfirmed','reconfirmed') THEN
        INSERT INTO stock_movements(inventory_id,branch_id,actor_id,previous,delta,balance,kind,reason)
        VALUES(NEW.id,NEW.branch_id,NEW.reporter_id,
          CASE WHEN OLD.tracking_enabled THEN OLD.quantity END,
          CASE WHEN OLD.tracking_enabled AND NEW.tracking_enabled THEN NEW.quantity-OLD.quantity END,
          CASE WHEN NEW.tracking_enabled THEN NEW.quantity END,
          NEW.update_source,'Stock observation');
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER ledger_reports AFTER INSERT OR UPDATE ON branch_inventory
        FOR EACH ROW EXECUTE FUNCTION record_stock_report();

    CREATE TABLE stock_documents (
        id uuid PRIMARY KEY, branch_id uuid NOT NULL REFERENCES pharmacy_branches,
        actor_id uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
        kind text NOT NULL CHECK(kind IN ('order','transfer','count')),
        state text NOT NULL CHECK(state IN ('draft','approved','partial','completed','cancelled','transit')),
        supplier_id uuid, expected date, destination uuid REFERENCES pharmacy_branches, note varchar(200),
        CHECK(branch_id<>destination),
        CHECK((kind='order')=(supplier_id IS NOT NULL) AND (kind='transfer')=(destination IS NOT NULL)),
        FOREIGN KEY(supplier_id,branch_id) REFERENCES suppliers(id,branch_id),
        UNIQUE(id,branch_id));
    CREATE INDEX stock_doc_branch ON stock_documents(branch_id,kind,created_at DESC);
    CREATE INDEX stock_doc_incoming ON stock_documents(destination,created_at DESC);
    CREATE TABLE stock_lines (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), document_id uuid NOT NULL, branch_id uuid NOT NULL,
        inventory_id uuid NOT NULL, batch_id uuid, requested int NOT NULL CHECK(requested>=0),
        received int NOT NULL DEFAULT 0 CHECK(received>=0 AND received<=requested),
        snapshot int NOT NULL, version int NOT NULL, unit varchar(32),
        FOREIGN KEY(document_id,branch_id) REFERENCES stock_documents(id,branch_id),
        FOREIGN KEY(inventory_id,branch_id) REFERENCES branch_inventory(id,branch_id),
        FOREIGN KEY(batch_id,inventory_id) REFERENCES stock_batches(id,inventory_id));
    CREATE INDEX line_document ON stock_lines(document_id);
    CREATE TABLE stock_events (
        id uuid PRIMARY KEY, document_id uuid NOT NULL REFERENCES stock_documents,
        actor_id uuid NOT NULL REFERENCES users, action text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
    CREATE INDEX event_document ON stock_events(document_id,created_at);
    CREATE TRIGGER immutable_records BEFORE UPDATE OR DELETE OR TRUNCATE ON stock_events
        FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change();
    """)
    op.execute(
        PUBLIC.replace("branch_inventory i", "stock_balances i").replace(
            "i.availability::text", "i.observed"
        )
    )


def downgrade() -> None:
    op.execute("""DO $$ BEGIN IF EXISTS(SELECT FROM stock_movements) OR EXISTS(SELECT FROM stock_documents)
      OR EXISTS(SELECT FROM suppliers) OR EXISTS(SELECT FROM stock_codes) OR EXISTS(SELECT FROM stock_batches)
      OR EXISTS(SELECT FROM branch_inventory WHERE unit IS NOT NULL OR safety_stock<>0)
      OR EXISTS(SELECT FROM branch_memberships WHERE NOT can_adjust)
      THEN RAISE EXCEPTION 'Preserve stock operations before downgrading'; END IF; END $$""")
    op.execute(PUBLIC)
    op.execute("""DROP INDEX inventory_history_at,inventory_history_version;
      DROP TRIGGER ledger_reports ON branch_inventory;
      DROP FUNCTION record_stock_report();
      DROP VIEW stock_balances,lot_balances;
      DROP TABLE stock_events,stock_lines,stock_documents,stock_movements,stock_batches,stock_codes,supply_links,suppliers;
      ALTER TABLE branch_inventory DROP COLUMN unit,DROP COLUMN safety_stock,DROP CONSTRAINT branch_inventory_id_branch_id_key;
      ALTER TABLE branch_memberships DROP COLUMN can_adjust;""")
