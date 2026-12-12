"""Persist report resolutions and branch reconfirmation requests."""

from alembic import op

revision = "0008_report_triage"
down_revision = "0007_branch_corrections"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TYPE accuracy_state ADD VALUE IF NOT EXISTS 'resolved'")
    op.execute("ALTER TABLE accuracy_reports ADD reconfirmation_requested_at timestamptz")


def downgrade() -> None:
    op.execute(
        """DO $$ BEGIN IF EXISTS(SELECT FROM accuracy_reports WHERE reconfirmation_requested_at IS NOT NULL OR state::text='resolved') THEN RAISE EXCEPTION 'Preserve triage history before downgrading'; END IF; END $$"""
    )
    op.execute("ALTER TABLE accuracy_reports DROP reconfirmation_requested_at")
