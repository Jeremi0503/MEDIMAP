"""Private registration records and time-bound directory eligibility."""

from alembic import op

revision = "0004_pharmacy_review"
down_revision = "0003_catalog_review"
branch_labels = None
depends_on = None

INVENTORY = """CREATE OR REPLACE VIEW public_inventory AS
SELECT b.public_id AS branch_id, m.public_id AS product_id, i.reported_at,
 CASE WHEN statement_timestamp() >= i.reported_at + interval '24 hours'
 THEN 'unconfirmed' ELSE i.availability::text END AS availability,
 (p.is_demo OR m.is_demo) AS is_demo
FROM branch_inventory i JOIN pharmacy_branches b ON b.id=i.branch_id
JOIN pharmacies p ON p.id=b.pharmacy_id JOIN medicine_catalog m ON m.id=i.product_id
WHERE b.active AND p.active AND b.verification_state='verified' AND p.verification_state='verified'
AND m.approval='approved' AND m.listed"""


def upgrade() -> None:
    for state in ("under_review", "rejected", "expired"):
        op.execute(f"ALTER TYPE verification_state ADD VALUE IF NOT EXISTS '{state}'")
    op.execute(
        "ALTER TABLE pharmacies ADD representative varchar(160), ADD contact_email varchar(320), ADD contact_number varchar(40)"
    )
    for table in ("pharmacies", "pharmacy_branches"):
        op.execute(f"""ALTER TABLE {table} ADD license_reference varchar(180),
        ADD reviewed_by uuid REFERENCES users(id) ON DELETE RESTRICT, ADD reviewed_at timestamptz,
        ADD decision_reason varchar(500), ADD revalidate_at timestamptz, ADD revision integer NOT NULL DEFAULT 1""")
    op.execute(
        "ALTER TABLE pharmacy_verifications ADD license_reference varchar(180), ADD revalidate_at timestamptz"
    )
    op.execute("""CREATE VIEW public_pharmacy_branches AS SELECT b.public_id AS id,b.name,b.address,b.phone,
      ST_Y(b.location::geometry) AS latitude, ST_X(b.location::geometry) AS longitude,p.is_demo
      FROM pharmacy_branches b JOIN pharmacies p ON p.id=b.pharmacy_id
      WHERE b.active AND p.active AND b.verification_state='verified' AND p.verification_state='verified'
      AND p.license_reference IS NOT NULL AND b.license_reference IS NOT NULL
      AND p.reviewed_by IS NOT NULL AND b.reviewed_by IS NOT NULL
      AND p.revalidate_at > statement_timestamp() AND b.revalidate_at > statement_timestamp()""")
    op.execute(
        INVENTORY
        + " AND EXISTS (SELECT 1 FROM public_pharmacy_branches eligible WHERE eligible.id=b.public_id)"
    )


def downgrade() -> None:
    # The earlier application cannot enforce time-limited approvals.
    for table in ("pharmacies", "pharmacy_branches"):
        op.execute(
            f"UPDATE {table} SET verification_state='pending' WHERE verification_state::text IN ('verified','under_review','rejected','expired')"
        )
    op.execute(INVENTORY)
    op.execute("DROP VIEW public_pharmacy_branches")
    op.execute("ALTER TABLE pharmacy_verifications DROP license_reference, DROP revalidate_at")
    for table in ("pharmacies", "pharmacy_branches"):
        op.execute(
            f"ALTER TABLE {table} DROP license_reference,DROP reviewed_by,DROP reviewed_at,DROP decision_reason,DROP revalidate_at,DROP revision"
        )
    op.execute("ALTER TABLE pharmacies DROP representative,DROP contact_email,DROP contact_number")
