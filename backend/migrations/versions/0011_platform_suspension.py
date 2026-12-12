"""Retain administrator authority over platform-wide suspensions."""

from alembic import op

revision = "0011_platform_suspension"
down_revision = "0010_catalog_visibility"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE users ADD platform_suspended boolean NOT NULL DEFAULT false CHECK (NOT platform_suspended OR NOT active)"
    )
    op.execute("""UPDATE users u SET platform_suspended=true WHERE NOT u.active AND
        (SELECT action FROM audit_logs WHERE resource_type='users' AND resource_id=u.id
         AND action IN ('account.suspended','account.activated') ORDER BY created_at DESC,id DESC LIMIT 1)='account.suspended'""")


def downgrade() -> None:
    op.execute("""DO $$ BEGIN IF EXISTS(SELECT FROM users WHERE platform_suspended) THEN
        RAISE EXCEPTION 'Resolve platform suspensions before downgrade'; END IF; END $$""")
    op.execute("ALTER TABLE users DROP platform_suspended")
