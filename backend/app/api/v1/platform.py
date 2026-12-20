"""Operator controls. Public and workforce announcements have separate projections."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from pydantic import AwareDatetime, BaseModel, Field, model_validator
from sqlalchemy import text

from app.api.errors import PrivateInputRoute
from app.api.v1.admin import Number, Size, collection
from app.api.v1.inventory import Input
from app.catalog.schemas import Page
from app.core.access import Actor, Admin, Database, settings
from app.core.policy import apply_policy
from app.stock.service import Name, Reason, Row, ensure, get, rows

router = APIRouter(route_class=PrivateInputRoute, tags=["Platform"])


def audit(
    db: Database, actor: Admin, identity: UUID, kind: str, action: str, reason: str | None = None
) -> None:
    db.execute(
        text(
            "INSERT INTO audit_logs(actor_id,resource_id,resource_type,action,reason) VALUES(:a,:id,:kind,:action,:reason)"
        ),
        dict(a=actor.id, id=identity, kind=kind, action=action, reason=reason),
    )


class Notice(BaseModel):
    title: str
    message: str
    kind: str
    ends_at: datetime


class City(BaseModel):
    name: str
    latitude: float
    longitude: float


class PublicPlatform(BaseModel):
    notices: list[Notice]
    locations: list[City]
    maintenance: bool
    reports_enabled: bool
    location_enabled: bool


def current(db: Database, demo: bool, audience: str) -> list[Row]:
    return rows(
        db,
        """SELECT title,message,kind,ends_at FROM notices WHERE is_demo=:demo AND audience IN (:audience,'all')
        AND withdrawn_at IS NULL AND starts_at<=now() AND ends_at>now() ORDER BY starts_at DESC,id LIMIT 8""",
        demo=demo,
        audience=audience,
    )


@router.get("/platform", response_model=PublicPlatform)
def public(request: Request, db: Database, demo: bool = False) -> Row:
    request.app.state.platform_limit.check(request)
    if demo and settings(request).app_env == "production":
        raise HTTPException(404, "Unavailable")
    p = apply_policy(db, demo, allow_maintenance=True)
    return dict(
        notices=current(db, demo, "public"),
        locations=rows(
            db,
            "SELECT name,latitude,longitude FROM supported_locations WHERE is_demo=:d AND active ORDER BY name",
            d=demo,
        ),
        maintenance=p["maintenance"],
        reports_enabled=p["reports_enabled"],
        location_enabled=p["location_enabled"],
    )


@router.get("/workspace/notices")
def dashboard(actor: Actor, db: Database) -> Row:
    p = db.info["policy"]
    return dict(
        notices=current(db, actor.is_demo, "admin" if actor.is_admin else "pharmacy"),
        maintenance=p["maintenance"],
        threshold=p["threshold"],
    )


class Policy(Input):
    expected_revision: int = Field(strict=True, gt=0)
    freshness_hours: int = Field(strict=True, ge=1, le=8760)
    threshold: int = Field(strict=True, ge=0, le=1000000)
    maintenance: bool = Field(strict=True)
    reports_enabled: bool = Field(strict=True)
    alerts_enabled: bool = Field(strict=True)
    location_enabled: bool = Field(strict=True)
    reason: Reason


@router.get("/admin/policy")
def policy(actor: Admin, db: Database) -> Row:
    p = db.info["policy"]
    return {
        **p,
        "freshness_hours": int(p["hours"]),
        "locations": rows(
            db,
            "SELECT id,name,latitude,longitude,active FROM supported_locations WHERE is_demo=:d ORDER BY name",
            d=actor.is_demo,
        ),
    }


@router.patch("/admin/policy")
def configure(body: Policy, actor: Admin, db: Database) -> Row:
    result = rows(
        db,
        """UPDATE platform_policies SET revision=revision+1,freshness_hours=:freshness_hours,
      threshold=:threshold,maintenance=:maintenance,reports_enabled=:reports_enabled,alerts_enabled=:alerts_enabled,
      location_enabled=:location_enabled,updated_at=now() WHERE is_demo=:demo AND revision=:expected_revision RETURNING id,revision""",
        demo=actor.is_demo,
        **body.model_dump(),
    )
    ensure(result, "Platform settings changed. Refresh and check again.")
    audit(db, actor, result[0]["id"], "platform_policies", "platform.configured", body.reason)
    db.commit()
    return result[0]


class Location(Input):
    id: UUID | None = None
    name: Name
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    active: bool = Field(strict=True)


@router.post("/admin/locations")
def location(body: Location, db: Database, actor: Admin) -> Row:
    if body.id:
        result = rows(
            db,
            """UPDATE supported_locations SET active=:active WHERE id=:id AND is_demo=:d RETURNING id""",
            id=body.id,
            d=actor.is_demo,
            active=body.active,
        )
    else:
        result = rows(
            db,
            """INSERT INTO supported_locations(is_demo,name,latitude,longitude,active) VALUES(:d,:name,:latitude,:longitude,:active)
        ON CONFLICT DO NOTHING RETURNING id""",
            d=actor.is_demo,
            **body.model_dump(),
        )
    ensure(result, "Check the location or use a unique name")
    audit(
        db,
        actor,
        result[0]["id"],
        "supported_locations",
        "location.enabled" if body.active else "location.disabled",
    )
    db.commit()
    return result[0]


class Announcement(Input):
    title: Name
    message: str = Field(min_length=1, max_length=600, pattern=r"\S")
    kind: Literal["announcement", "maintenance"]
    audience: Literal["admin", "pharmacy", "public", "all"]
    starts_at: AwareDatetime
    ends_at: AwareDatetime

    @model_validator(mode="after")
    def timing(self) -> "Announcement":
        if self.starts_at >= self.ends_at:
            raise ValueError("Choose a later end time")
        return self


@router.get("/admin/notices")
def announcements(
    actor: Admin, db: Database, page: Number = 1, page_size: Size = 15
) -> Page[dict[str, object]]:
    return collection(
        db,
        """SELECT *,CASE WHEN withdrawn_at IS NOT NULL THEN 'withdrawn' WHEN starts_at>now() THEN 'scheduled'
    WHEN ends_at<=now() THEN 'ended' ELSE 'active' END status FROM notices WHERE is_demo=:d ORDER BY created_at DESC,id""",
        {"d": actor.is_demo},
        page,
        page_size,
    )


@router.post("/admin/notices")
def publish(body: Announcement, actor: Admin, db: Database) -> Row:
    result = get(
        db,
        """INSERT INTO notices(author_id,is_demo,title,message,kind,audience,starts_at,ends_at)
      VALUES(:a,:d,:title,:message,:kind,:audience,:starts_at,:ends_at) RETURNING id""",
        a=actor.id,
        d=actor.is_demo,
        **body.model_dump(),
    )
    audit(db, actor, result["id"], "notices", "notice.published")
    db.commit()
    return result


@router.patch("/admin/notices/{nid}")
def withdraw(nid: UUID, actor: Admin, db: Database) -> Row:
    result = get(
        db,
        "UPDATE notices SET withdrawn_at=now() WHERE id=:id AND is_demo=:d AND withdrawn_at IS NULL RETURNING id",
        id=nid,
        d=actor.is_demo,
    )
    audit(db, actor, nid, "notices", "notice.withdrawn")
    db.commit()
    return result
