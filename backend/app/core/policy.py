"""Apply dataset policy only for the current database transaction."""

from typing import Any

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session


def apply_policy(db: Session, demo: bool, *, allow_maintenance: bool = False) -> dict[str, Any]:
    if db.info.get("policy", {}).get("is_demo") != demo:
        db.info["policy"] = dict(
            db.execute(
                text("""SELECT p.*,
        set_config('medicinemap.freshness_hours',coalesce(p.freshness_hours::text,current_setting('medicinemap.freshness_hours')),true) hours
        FROM platform_policies p WHERE is_demo=:demo"""),
                {"demo": demo},
            )
            .mappings()
            .one()
        )
    policy: dict[str, Any] = db.info["policy"]
    if policy["maintenance"] and not allow_maintenance:
        raise HTTPException(503, "Maintenance in progress. Try again later.")
    return policy
