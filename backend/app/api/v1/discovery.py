"""Anonymous product selection and branch discovery."""

from datetime import datetime
from threading import Lock
from time import monotonic
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select, text

from app.api.errors import PrivateInputRoute
from app.api.v1.catalog import detail_public, scope, search_public
from app.api.v1.inventory import Status, labels, stored
from app.catalog.schemas import Page, Product
from app.catalog.search import eligible
from app.core.access import Database, settings
from app.db.models import AccuracyReport, MedicineProduct
from app.pharmacies.schemas import Interval


class DiscoveryRoute(PrivateInputRoute):
    domain = "discovery"


class RateLimit:
    """Bounded process-local counters. Store neither addresses nor request parameters."""

    def __init__(self, maximum: int | None = None) -> None:
        self.maximum = maximum
        self.lock = Lock()
        self.counters: dict[int, tuple[int, int]] = {}

    def check(self, request: Request) -> None:
        slot = hash(request.client.host if request.client else "") % 65536
        window = int(monotonic() // 60)
        with self.lock:
            previous, count = self.counters.get(slot, (window, 0))
            count = count + 1 if previous == window else 1
            self.counters[slot] = (window, count)
        if count > (self.maximum or settings(request).discovery_requests_per_minute):
            raise HTTPException(429, "Too many requests. Retry in one minute.")


def limited(request: Request) -> None:
    request.app.state.discovery_limit.check(request)


router = APIRouter(
    tags=["Public discovery"], route_class=DiscoveryRoute, dependencies=[Depends(limited)]
)
router.add_api_route("/medicines", search_public, methods=["GET"], response_model=Page[Product])
router.add_api_route(
    "/medicines/autocomplete", search_public, methods=["GET"], response_model=Page[Product]
)


@router.get("/medicines/{id}")
def medicine(id: UUID, request: Request, db: Database, demo: bool = False) -> Product:
    return detail_public(id, request, db, demo)


class Filters(BaseModel):
    latitude: float | None = Field(default=None, ge=-90, le=90, allow_inf_nan=False)
    longitude: float | None = Field(default=None, ge=-180, le=180, allow_inf_nan=False)
    radius_km: float | None = Field(default=None, ge=0.1, le=50, allow_inf_nan=False)
    open_now: bool | None = None
    always_open: bool = False
    page: int = Field(default=1, ge=1, le=100)
    page_size: int = Field(default=20, ge=1, le=50)
    demo: bool = False

    @model_validator(mode="after")
    def coordinates(self) -> "Filters":
        if (self.latitude is None) != (self.longitude is None) or (
            self.latitude is None and self.radius_km is not None
        ):
            raise ValueError("Supply both coordinates for location filtering")
        return self


class AvailabilityFilters(Filters):
    product_id: UUID
    availability: Status | None = None
    branch_id: UUID | None = None
    sort: Literal["availability", "distance"] = "availability"


class FinderFilters(Filters):
    model_config = {"extra": "forbid"}
    product_ids: list[UUID] = Field(min_length=1, max_length=10)
    complete_only: bool = False
    branch_id: UUID | None = None


class Observation(BaseModel):
    product_id: UUID
    availability: Status
    last_confirmed_at: datetime | None
    expires_at: datetime | None


class Branch(BaseModel):
    branch_id: UUID
    name: str
    address: str
    latitude: float
    longitude: float
    straight_line_distance_m: float | None
    verification_status: Literal["verified"] = "verified"
    hours: list[Interval]
    hours_timezone: Literal["Asia/Manila"] = "Asia/Manila"
    open_now: bool | None
    contact_number: str | None
    directions_url: str
    is_demo: bool
    availability: Status | None
    last_confirmed_at: datetime | None
    expires_at: datetime | None
    observations: list[Observation] = Field(default_factory=list)


def branches(db: Database, filters: Filters, branch_id: UUID | None = None) -> Page[Branch]:
    where = ["v.is_demo=:demo"]
    join = ""
    status = "NULL::text"
    confirmed = "NULL::timestamptz"
    distance = "NULL::double precision"
    order = []
    observations = "'[]'::json"
    params: dict[str, object] = dict(
        demo=filters.demo,
        limit=filters.page_size + 1,
        offset=(filters.page - 1) * filters.page_size,
    )
    if isinstance(filters, AvailabilityFilters):
        join = """JOIN stock_balances i ON i.branch_id=b.id
          JOIN medicine_catalog m ON m.id=i.product_id"""
        where.append("""m.public_id=:product AND m.is_demo=v.is_demo AND m.listed AND m.approval='approved'
            AND m.archived_at IS NULL AND m.reviewer_id IS NOT NULL AND m.reviewed_at IS NOT NULL""")
        params["product"] = filters.product_id
        confirmed = "i.reported_at"
        status = "inventory_status(i.observed,i.reported_at,statement_timestamp())"
        if filters.availability:
            where.append(status + "=:status")
            params["status"] = stored[filters.availability]
        if filters.sort == "distance" and filters.latitude is None:
            raise HTTPException(422, "Distance sorting requires a location")
        if filters.sort == "availability":
            order.append(
                f"CASE WHEN {status} IN ('available','low_stock') THEN 0 WHEN {status}='out_of_stock' THEN 1 ELSE 2 END"
            )
    if isinstance(filters, FinderFilters):
        params["products"] = filters.product_ids
        join = """JOIN (
          SELECT branch_id,
            count(*) FILTER (WHERE availability IN ('available','low_stock')) AS coverage,
            max(reported_at) FILTER (WHERE availability IN ('available','low_stock')) AS latest,
            json_agg(json_build_object('product_id', product_id, 'availability', availability,
              'last_confirmed_at',reported_at,'expires_at',reported_at +
              make_interval(hours => current_setting('medicinemap.freshness_hours')::integer))
              ORDER BY product_id) AS observations
          FROM public_inventory WHERE product_id = ANY(CAST(:products AS uuid[])) AND is_demo=:demo
          GROUP BY branch_id
        ) coverage ON coverage.branch_id=v.id"""
        observations = "coverage.observations"
        if filters.complete_only:
            where.append("coverage.coverage=:needed")
            params["needed"] = len(filters.product_ids)
        order.extend(
            [
                "coverage.coverage DESC",
                "coverage.latest DESC NULLS LAST",
                "schedule.open_now DESC NULLS LAST",
            ]
        )
    if filters.always_open:
        # Split/overnight intervals wrap into the following week. Merge overlaps before testing coverage.
        where.append("""(SELECT range_agg(numrange(start_time, end_time, '[)')) @> numrange(604800,1209600,'[)')
            FROM (SELECT (h.weekday + 7*w.n)*86400 + extract(epoch from h.opens_at) AS start_time,
              (h.weekday + 7*w.n)*86400 + extract(epoch from h.closes_at)
              + CASE WHEN h.closes_at<h.opens_at THEN 86400 ELSE 0 END AS end_time
              FROM business_hours h CROSS JOIN generate_series(0,1) w(n)
              WHERE h.branch_id=b.id) intervals)""")
    if branch_id:
        where.append("b.public_id=:branch")
        params["branch"] = branch_id
    if filters.latitude is not None:
        point = "ST_SetSRID(ST_MakePoint(:lon,:lat),4326)::geography"
        distance = f"ST_Distance(b.location,{point})"
        where.append(f"ST_DWithin(b.location,{point},:meters)")
        params.update(
            lat=filters.latitude, lon=filters.longitude, meters=(filters.radius_km or 10) * 1000
        )
        order.append("straight_line_distance_m")
    if isinstance(filters, AvailabilityFilters):
        order.append("i.reported_at DESC NULLS LAST")
    if filters.open_now is not None:
        where.append("schedule.open_now=:open")
        params["open"] = filters.open_now
    order.extend(["v.name", "v.id"])
    query = f"""SELECT v.id AS branch_id,v.name,v.address,v.phone AS contact_number,v.latitude,v.longitude,v.is_demo,
        {distance} AS straight_line_distance_m,{status} AS availability,{confirmed} AS last_confirmed_at,
        {confirmed} + make_interval(hours => current_setting('medicinemap.freshness_hours')::integer) AS expires_at,
        {observations} AS observations, schedule.hours,schedule.open_now FROM public_pharmacy_branches v
        JOIN pharmacy_branches b ON b.public_id=v.id {join}
        LEFT JOIN LATERAL (SELECT coalesce(json_agg(json_build_object('weekday',weekday,'opens_at',opens_at,'closes_at',closes_at)
        ORDER BY weekday,opens_at),'[]') AS hours,
        bool_or(branch_interval_open(weekday,opens_at,closes_at,statement_timestamp() AT TIME ZONE 'Asia/Manila')) AS open_now
        FROM business_hours WHERE branch_id=b.id) schedule ON true
        WHERE {" AND ".join(where)} ORDER BY {",".join(order)} LIMIT :limit OFFSET :offset"""
    rows = db.execute(text(query), params).mappings().all()
    items = []
    for row in rows[: filters.page_size]:
        values = dict(row)
        for item in values["observations"]:
            item["availability"] = labels[item["availability"]]
        values["availability"] = labels[row["availability"]] if row["availability"] else None
        values["directions_url"] = (
            f"https://www.google.com/maps/dir/?api=1&destination={row['latitude']},{row['longitude']}"
        )
        items.append(Branch.model_validate(values))
    return Page(
        items=items,
        page=filters.page,
        page_size=filters.page_size,
        has_more=len(rows) > filters.page_size,
    )


@router.get("/pharmacies/nearby")
def nearby(request: Request, db: Database, filters: Annotated[Filters, Query()]) -> Page[Branch]:
    scope(request, filters.demo)
    if filters.latitude is None:
        raise HTTPException(422, "Nearby search requires coordinates")
    return branches(db, filters)


@router.get("/pharmacies/{branch_id}")
def pharmacy(branch_id: UUID, request: Request, db: Database, demo: bool = False) -> Branch:
    scope(request, demo)
    results = branches(db, Filters(demo=demo), branch_id)
    if not results.items:
        raise HTTPException(404, "Branch unavailable")
    return results.items[0]


@router.get("/availability")
def availability(
    request: Request, db: Database, filters: Annotated[AvailabilityFilters, Query()]
) -> Page[Branch]:
    detail_public(filters.product_id, request, db, filters.demo)
    return branches(db, filters, filters.branch_id)


@router.post("/finder")
def finder(request: Request, db: Database, filters: FinderFilters) -> Page[Branch]:
    scope(request, filters.demo)
    from app.core.policy import apply_policy

    apply_policy(db, filters.demo)
    if len(set(filters.product_ids)) != len(filters.product_ids):
        raise HTTPException(422, "Choose distinct products")
    products = eligible(
        select(MedicineProduct).where(
            MedicineProduct.is_demo == filters.demo,
            MedicineProduct.public_id.in_(filters.product_ids),
        )
    ).with_only_columns(MedicineProduct.public_id)
    if set(db.scalars(products)) != set(filters.product_ids):
        raise HTTPException(404, "A selected product is unavailable")
    return branches(db, filters, filters.branch_id)


class Correction(BaseModel):
    model_config = {"extra": "forbid"}
    issue: Literal[
        "availability_incorrect",
        "details_incorrect",
        "incorrect_hours",
        "incorrect_contact",
        "incorrect_location",
        "other_accuracy",
    ]
    product_id: UUID | None = None


@router.post("/pharmacies/{branch_id}/corrections", status_code=204)
def correction(
    branch_id: UUID, body: Correction, request: Request, db: Database, demo: bool = False
) -> Response:
    scope(request, demo)
    request.app.state.correction_limit.check(request)
    internal_branch = db.scalar(
        text(
            """SELECT b.id FROM public_pharmacy_branches v JOIN pharmacy_branches b ON b.public_id=v.id WHERE v.id=:id AND v.is_demo=:demo FOR UPDATE OF b"""
        ),
        dict(id=branch_id, demo=demo),
    )
    if not internal_branch:
        raise HTTPException(404, "Branch unavailable")
    inventory = None
    if body.issue == "availability_incorrect":
        if body.product_id is None:
            raise HTTPException(422, "Select a product")
        detail_public(body.product_id, request, db, demo)
        inventory = db.scalar(
            text(
                """SELECT i.id FROM branch_inventory i JOIN medicine_catalog m ON i.product_id=m.id WHERE i.branch_id=:branch AND m.public_id=:product"""
            ),
            dict(branch=internal_branch, product=body.product_id),
        )
        if inventory is None:
            raise HTTPException(404, "Report unavailable")
    # Serialize matching submissions on the branch lock; retain one open report per ten-minute window.
    recent = db.scalar(
        text("""SELECT id FROM accuracy_reports WHERE
        ((inventory_id=CAST(:inventory AS uuid)) OR (branch_id=CAST(:branch AS uuid))) AND issue::text=:issue
        AND state='open' AND created_at >= statement_timestamp()-interval '10 minutes' LIMIT 1"""),
        dict(inventory=inventory, branch=None if inventory else internal_branch, issue=body.issue),
    )
    if recent:
        return Response(status_code=204)
    db.add(
        AccuracyReport(
            branch_id=None if inventory else internal_branch,
            inventory_id=inventory,
            issue=body.issue,
        )
    )
    db.commit()
    return Response(status_code=204)
