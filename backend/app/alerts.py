"""Send generic single-use updates through an operator configured, verified-recipient relay."""

import json
from http.client import HTTPException, HTTPSConnection
from urllib.parse import urlsplit

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.database import make_engine


def relay_enabled(config: Settings) -> bool:
    url = urlsplit(config.alert_relay_url)
    return bool(
        url.scheme == "https" and url.hostname and not url.username and config.alert_relay_token
    )


def deliver(config: Settings, key: str, email: str | None, subscription: object) -> None:
    url = urlsplit(config.alert_relay_url)
    if not relay_enabled(config) or not config.alert_relay_token:
        raise ValueError("Configure a verified-recipient notification relay")
    connection = HTTPSConnection(url.hostname or "", url.port, timeout=6)
    try:
        payload = json.dumps(
            {
                "email": email,
                "push": subscription,
                "message": "A saved availability report changed. Open MedicineMap to review it.",
            }
        )
        connection.request(
            "POST",
            url.path or "/",
            payload,
            {
                "Content-Type": "application/json",
                "Authorization": "Bearer " + config.alert_relay_token.get_secret_value(),
                "Idempotency-Key": key,
            },
        )
        if connection.getresponse().status not in (200, 201, 202, 204):
            raise RuntimeError("Notification relay rejected delivery")
    finally:
        connection.close()


def dispatch(db: Session, config: Settings) -> int:
    from app.core.policy import apply_policy

    p = apply_policy(db, False, allow_maintenance=True)
    if not p["alerts_enabled"] or p["maintenance"]:
        return 0
    rows = db.execute(
        text("""SELECT s.id,CASE WHEN c.email_alerts THEN c.email END AS recipient,c.push_subscription
        FROM customer_saved s JOIN customers c ON c.id=s.customer_id
        JOIN public_inventory i ON i.branch_id=s.branch_id AND i.product_id=s.product_ids[1]
        WHERE NOT c.is_demo AND NOT i.is_demo AND s.delivered_at IS NULL AND NOT s.dismissed
        AND (c.email_alerts OR c.push_subscription IS NOT NULL)
        AND i.reported_at>s.created_at AND i.availability IN ('available','low_stock')
        ORDER BY s.created_at LIMIT 20 FOR UPDATE OF s SKIP LOCKED""")
    ).all()
    failures = 0
    for row in rows:
        try:
            deliver(config, str(row.id), row.recipient, row.push_subscription)
        except (OSError, HTTPException, RuntimeError):
            failures += 1
            continue
        db.execute(
            text("UPDATE customer_saved SET delivered_at=now() WHERE id=:id"), {"id": row.id}
        )
    db.execute(
        text("INSERT INTO job_runs(job,processed,failures) VALUES ('alerts',:total,:failed)"),
        dict(total=len(rows), failed=failures),
    )
    return failures


if __name__ == "__main__":
    config = Settings()
    url = config.database_url
    if not url or not relay_enabled(config):
        raise SystemExit("Set database and HTTPS relay configuration")
    with Session(make_engine(url, config.inventory_freshness_hours)) as db, db.begin():
        db.execute(text("DELETE FROM customer_sessions WHERE expires_at<=now()"))
        failed = dispatch(db, config)
    if failed:
        raise SystemExit(f"{failed} failed alert deliveries")
