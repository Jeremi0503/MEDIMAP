"""Isolate opt-in customer data from portal identities and stock history."""

from alembic import op

revision = "0012_customer"
down_revision = "0011_platform_suspension"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""CREATE TABLE customers (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email varchar(320) NOT NULL CHECK (email=lower(trim(email))),
        password_hash text NOT NULL,
        is_demo boolean NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        email_alerts boolean NOT NULL DEFAULT false,
        push_subscription jsonb,
        UNIQUE(email, is_demo)
    )""")
    op.execute("""CREATE TABLE customer_sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        customer_id uuid NOT NULL REFERENCES customers ON DELETE CASCADE,
        token_digest text UNIQUE NOT NULL, csrf_digest text NOT NULL,
        expires_at timestamptz NOT NULL DEFAULT now()+interval '8 hours'
    )""")
    op.execute("CREATE INDEX customer_sessions_owner ON customer_sessions(customer_id)")
    op.execute("""CREATE TABLE customer_saved (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        customer_id uuid NOT NULL REFERENCES customers ON DELETE CASCADE,
        branch_id uuid REFERENCES pharmacy_branches(public_id),
        product_ids uuid[] NOT NULL DEFAULT '{}',
        created_at timestamptz NOT NULL DEFAULT now(),
        dismissed boolean NOT NULL DEFAULT false,
        delivered_at timestamptz,
        CHECK ((branch_id IS NULL AND cardinality(product_ids) BETWEEN 1 AND 10)
            OR (branch_id IS NOT NULL AND cardinality(product_ids) <= 1)),
        UNIQUE NULLS NOT DISTINCT (customer_id,branch_id,product_ids)
    )""")


def downgrade() -> None:
    op.execute("""DO $$ BEGIN IF EXISTS (SELECT FROM customers) THEN
      RAISE EXCEPTION 'Preserve customer data before downgrade'; END IF; END $$""")
    op.execute("DROP TABLE customer_saved, customer_sessions, customers")
