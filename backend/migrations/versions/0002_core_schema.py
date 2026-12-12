"""Create MedicineMap core tables and public inventory projection."""

from alembic import op

revision = "0002_core_schema"
down_revision = "0001_enable_postgis"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""CREATE TYPE verification_state AS ENUM ('pending', 'verified', 'suspended')""")
    op.execute("""CREATE TYPE branch_role AS ENUM ('staff', 'manager')""")
    op.execute("""CREATE TYPE catalog_approval AS ENUM ('draft', 'approved', 'suspended')""")
    op.execute("""CREATE TYPE availability_state AS ENUM ('available', 'out_of_stock')""")
    op.execute(
        """CREATE TYPE accuracy_issue AS ENUM ('availability_incorrect', 'details_incorrect')"""
    )
    op.execute("""CREATE TYPE accuracy_state AS ENUM ('open', 'reviewed', 'dismissed')""")
    op.execute("""CREATE TABLE users (
	email VARCHAR(320) NOT NULL, 
	password_hash VARCHAR(512), 
	active BOOLEAN DEFAULT true NOT NULL, 
	is_admin BOOLEAN DEFAULT false NOT NULL, 
	is_demo BOOLEAN DEFAULT false NOT NULL, 
	id UUID DEFAULT gen_random_uuid() NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (id), 
	CHECK (email = lower(trim(email)) AND email <> ''), 
	UNIQUE (email)
)""")
    op.execute("""CREATE TABLE pharmacies (
	name VARCHAR(160) NOT NULL, 
	verification_state verification_state DEFAULT 'pending' NOT NULL, 
	active BOOLEAN DEFAULT true NOT NULL, 
	is_demo BOOLEAN DEFAULT false NOT NULL, 
	id UUID DEFAULT gen_random_uuid() NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (id)
)""")
    op.execute("""CREATE TABLE medicine_catalog (
	public_id UUID DEFAULT gen_random_uuid() NOT NULL, 
	generic_name VARCHAR(160) NOT NULL, 
	brand_name VARCHAR(160), 
	strength VARCHAR(80) NOT NULL, 
	dosage_form VARCHAR(80) NOT NULL, 
	approval catalog_approval DEFAULT 'draft' NOT NULL, 
	listed BOOLEAN DEFAULT false NOT NULL, 
	is_demo BOOLEAN DEFAULT false NOT NULL, 
	id UUID DEFAULT gen_random_uuid() NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (id), 
	CHECK (NOT listed OR approval = 'approved'), 
	UNIQUE (public_id)
)""")
    op.execute("""CREATE TABLE auth_sessions (
	user_id UUID NOT NULL, 
	token_digest VARCHAR(128) NOT NULL, 
	csrf_digest VARCHAR(128) NOT NULL, 
	expires_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	revoked_at TIMESTAMP WITH TIME ZONE, 
	id UUID DEFAULT gen_random_uuid() NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (id), 
	CHECK (expires_at > created_at), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE RESTRICT, 
	UNIQUE (token_digest)
)""")
    op.execute("""CREATE INDEX ix_auth_sessions_user_id ON auth_sessions (user_id)""")
    op.execute("""CREATE TABLE pharmacy_branches (
	pharmacy_id UUID NOT NULL, 
	public_id UUID DEFAULT gen_random_uuid() NOT NULL, 
	name VARCHAR(160) NOT NULL, 
	address VARCHAR(400) NOT NULL, 
	phone VARCHAR(40), 
	location geography(Point,4326) NOT NULL, 
	verification_state verification_state DEFAULT 'pending' NOT NULL, 
	active BOOLEAN DEFAULT true NOT NULL, 
	id UUID DEFAULT gen_random_uuid() NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (id, pharmacy_id), 
	FOREIGN KEY(pharmacy_id) REFERENCES pharmacies (id) ON DELETE RESTRICT, 
	UNIQUE (public_id)
)""")
    op.execute(
        """CREATE INDEX ix_pharmacy_branches_pharmacy_id ON pharmacy_branches (pharmacy_id)"""
    )
    op.execute("""CREATE INDEX ix_branch_location ON pharmacy_branches USING gist (location)""")
    op.execute("""CREATE TABLE medicine_aliases (
	product_id UUID NOT NULL, 
	alias VARCHAR(180) NOT NULL, 
	id UUID DEFAULT gen_random_uuid() NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (product_id, alias), 
	FOREIGN KEY(product_id) REFERENCES medicine_catalog (id) ON DELETE RESTRICT
)""")
    op.execute("""CREATE INDEX ix_medicine_aliases_product_id ON medicine_aliases (product_id)""")
    op.execute("""CREATE INDEX ix_medicine_aliases_alias ON medicine_aliases (alias)""")
    op.execute("""CREATE TABLE audit_logs (
	actor_id UUID, 
	action VARCHAR(100) NOT NULL, 
	resource_type VARCHAR(100) NOT NULL, 
	resource_id UUID NOT NULL, 
	id UUID DEFAULT gen_random_uuid() NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(actor_id) REFERENCES users (id) ON DELETE RESTRICT
)""")
    op.execute("""CREATE INDEX ix_audit_logs_actor_id ON audit_logs (actor_id)""")
    op.execute("""CREATE INDEX ix_audit_logs_resource_id ON audit_logs (resource_id)""")
    op.execute("""CREATE INDEX ix_audit_created ON audit_logs (created_at)""")
    op.execute("""CREATE TABLE branch_memberships (
	user_id UUID NOT NULL, 
	branch_id UUID NOT NULL, 
	role branch_role NOT NULL, 
	revoked_at TIMESTAMP WITH TIME ZONE, 
	id UUID DEFAULT gen_random_uuid() NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (user_id, branch_id), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE RESTRICT, 
	FOREIGN KEY(branch_id) REFERENCES pharmacy_branches (id) ON DELETE RESTRICT
)""")
    op.execute("""CREATE INDEX ix_branch_memberships_branch_id ON branch_memberships (branch_id)""")
    op.execute("""CREATE INDEX ix_branch_memberships_user_id ON branch_memberships (user_id)""")
    op.execute("""CREATE TABLE pharmacy_verifications (
	pharmacy_id UUID NOT NULL, 
	branch_id UUID, 
	reviewer_id UUID NOT NULL, 
	decision verification_state NOT NULL, 
	reason VARCHAR(500) NOT NULL, 
	id UUID DEFAULT gen_random_uuid() NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(branch_id, pharmacy_id) REFERENCES pharmacy_branches (id, pharmacy_id) ON DELETE RESTRICT, 
	FOREIGN KEY(pharmacy_id) REFERENCES pharmacies (id) ON DELETE RESTRICT, 
	FOREIGN KEY(reviewer_id) REFERENCES users (id) ON DELETE RESTRICT
)""")
    op.execute(
        """CREATE INDEX ix_pharmacy_verifications_branch_id ON pharmacy_verifications (branch_id)"""
    )
    op.execute(
        """CREATE INDEX ix_pharmacy_verifications_reviewer_id ON pharmacy_verifications (reviewer_id)"""
    )
    op.execute(
        """CREATE INDEX ix_pharmacy_verifications_pharmacy_id ON pharmacy_verifications (pharmacy_id)"""
    )
    op.execute("""CREATE TABLE branch_inventory (
	branch_id UUID NOT NULL, 
	product_id UUID NOT NULL, 
	quantity INTEGER, 
	low_stock_threshold INTEGER DEFAULT '0' NOT NULL, 
	availability availability_state NOT NULL, 
	reporter_id UUID NOT NULL, 
	reported_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	id UUID DEFAULT gen_random_uuid() NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (branch_id, product_id), 
	CHECK (quantity >= 0), 
	CHECK (low_stock_threshold >= 0), 
	FOREIGN KEY(branch_id) REFERENCES pharmacy_branches (id) ON DELETE RESTRICT, 
	FOREIGN KEY(product_id) REFERENCES medicine_catalog (id) ON DELETE RESTRICT, 
	FOREIGN KEY(reporter_id) REFERENCES users (id) ON DELETE RESTRICT
)""")
    op.execute("""CREATE INDEX ix_branch_inventory_reporter_id ON branch_inventory (reporter_id)""")
    op.execute("""CREATE INDEX ix_branch_inventory_product_id ON branch_inventory (product_id)""")
    op.execute("""CREATE INDEX ix_branch_inventory_branch_id ON branch_inventory (branch_id)""")
    op.execute("""CREATE TABLE business_hours (
	branch_id UUID NOT NULL, 
	weekday INTEGER NOT NULL, 
	opens_at TIME WITHOUT TIME ZONE NOT NULL, 
	closes_at TIME WITHOUT TIME ZONE NOT NULL, 
	id UUID DEFAULT gen_random_uuid() NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (branch_id, weekday, opens_at), 
	CHECK (weekday BETWEEN 0 AND 6 AND opens_at < closes_at), 
	FOREIGN KEY(branch_id) REFERENCES pharmacy_branches (id) ON DELETE RESTRICT
)""")
    op.execute("""CREATE INDEX ix_business_hours_branch_id ON business_hours (branch_id)""")
    op.execute("""CREATE TABLE inventory_history (
	inventory_id UUID NOT NULL, 
	quantity INTEGER, 
	low_stock_threshold INTEGER NOT NULL, 
	availability availability_state NOT NULL, 
	reporter_id UUID NOT NULL, 
	reported_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	id UUID DEFAULT gen_random_uuid() NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(inventory_id) REFERENCES branch_inventory (id) ON DELETE RESTRICT, 
	FOREIGN KEY(reporter_id) REFERENCES users (id) ON DELETE RESTRICT
)""")
    op.execute(
        """CREATE INDEX ix_inventory_history_reporter_id ON inventory_history (reporter_id)"""
    )
    op.execute(
        """CREATE INDEX ix_inventory_history_inventory_id ON inventory_history (inventory_id)"""
    )
    op.execute("""CREATE TABLE accuracy_reports (
	inventory_id UUID NOT NULL, 
	issue accuracy_issue NOT NULL, 
	state accuracy_state DEFAULT 'open' NOT NULL, 
	id UUID DEFAULT gen_random_uuid() NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(inventory_id) REFERENCES branch_inventory (id) ON DELETE RESTRICT
)""")
    op.execute(
        """CREATE INDEX ix_accuracy_reports_inventory_id ON accuracy_reports (inventory_id)"""
    )
    op.execute(
        """CREATE UNIQUE INDEX uq_catalog_identity ON medicine_catalog (lower(trim(generic_name)), lower(trim(coalesce(brand_name, ''))), lower(trim(strength)), lower(trim(dosage_form)))"""
    )
    op.execute("""CREATE FUNCTION record_inventory_change() RETURNS trigger LANGUAGE plpgsql AS $$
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
    op.execute("""CREATE TRIGGER inventory_snapshot AFTER INSERT OR UPDATE ON branch_inventory
FOR EACH ROW EXECUTE FUNCTION record_inventory_change()""")
    op.execute("""CREATE FUNCTION reject_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Historical records are append-only';
END $$""")
    op.execute("""CREATE TRIGGER immutable_records BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_logs
FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change()""")
    op.execute("""CREATE TRIGGER immutable_records BEFORE UPDATE OR DELETE OR TRUNCATE ON inventory_history
FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change()""")
    op.execute("""CREATE TRIGGER immutable_records BEFORE UPDATE OR DELETE OR TRUNCATE ON pharmacy_verifications
FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change()""")
    op.execute("""CREATE VIEW public_inventory AS
SELECT b.public_id AS branch_id, m.public_id AS product_id, i.reported_at,
       CASE WHEN statement_timestamp() >= i.reported_at + interval '24 hours'
            THEN 'unconfirmed' ELSE i.availability::text END AS availability,
       (p.is_demo OR m.is_demo) AS is_demo
FROM branch_inventory i
JOIN pharmacy_branches b ON b.id = i.branch_id
JOIN pharmacies p ON p.id = b.pharmacy_id
JOIN medicine_catalog m ON m.id = i.product_id
WHERE b.active AND p.active AND b.verification_state = 'verified'
  AND p.verification_state = 'verified' AND m.approval = 'approved' AND m.listed""")


def downgrade() -> None:
    op.execute("DROP VIEW public_inventory")
    op.execute("DROP TABLE accuracy_reports")
    op.execute("DROP TABLE inventory_history")
    op.execute("DROP TABLE business_hours")
    op.execute("DROP TABLE branch_inventory")
    op.execute("DROP TABLE pharmacy_verifications")
    op.execute("DROP TABLE branch_memberships")
    op.execute("DROP TABLE audit_logs")
    op.execute("DROP TABLE medicine_aliases")
    op.execute("DROP TABLE pharmacy_branches")
    op.execute("DROP TABLE auth_sessions")
    op.execute("DROP TABLE medicine_catalog")
    op.execute("DROP TABLE pharmacies")
    op.execute("DROP TABLE users")
    op.execute("DROP FUNCTION record_inventory_change()")
    op.execute("DROP FUNCTION reject_history_change()")
    op.execute("DROP TYPE verification_state")
    op.execute("DROP TYPE branch_role")
    op.execute("DROP TYPE catalog_approval")
    op.execute("DROP TYPE availability_state")
    op.execute("DROP TYPE accuracy_issue")
    op.execute("DROP TYPE accuracy_state")
