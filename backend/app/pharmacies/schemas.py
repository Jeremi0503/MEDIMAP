from datetime import datetime, time, timedelta
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, model_validator

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
Address = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=400)]
License = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]
Phone = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=5, max_length=40, pattern=r"^[+0-9][0-9() .-]*$"
    ),
]
Email = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=3, max_length=320, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$"
    ),
]
Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)


class Interval(Input):
    weekday: int = Field(ge=0, le=6)
    opens_at: time
    closes_at: time

    @model_validator(mode="after")
    def valid_interval(self) -> Self:
        if self.opens_at.tzinfo or self.closes_at.tzinfo or self.opens_at == self.closes_at:
            raise ValueError("Use distinct local opening and closing times")
        return self


class Schedule(Input):
    hours: list[Interval] = Field(max_length=28)

    @model_validator(mode="after")
    def disjoint(self) -> Self:
        spans = []
        monday = datetime(2000, 1, 3)
        for hour in self.hours:
            day = monday + timedelta(days=hour.weekday)
            start = datetime.combine(day, hour.opens_at)
            end = datetime.combine(day, hour.closes_at)
            if end < start:
                end += timedelta(days=1)
            spans.extend([(start, end), (start + timedelta(weeks=1), end + timedelta(weeks=1))])
        spans.sort()
        if any(a[1] > b[0] for a, b in zip(spans, spans[1:], strict=False)):
            raise ValueError("Overlapping hours")
        return self


class BranchDetails(Input):
    name: Name
    address: Address
    latitude: float = Field(ge=-90, le=90, allow_inf_nan=False)
    longitude: float = Field(ge=-180, le=180, allow_inf_nan=False)
    phone: Phone | None = None
    license_reference: License


class NewBranch(BranchDetails, Schedule):
    pass


class OrganizationDetails(Input):
    name: Name
    representative: Name
    contact_email: Email
    contact_number: Phone
    license_reference: License


class Registration(OrganizationDetails):
    branches: list[NewBranch] = Field(min_length=1, max_length=25)


class Receipt(BaseModel):
    organization_id: UUID
    branch_ids: list[UUID]
    status: Literal["pending"] = "pending"


class Review(Input):
    status: Literal["under_review", "verified", "rejected", "suspended", "expired"]
    expected_revision: int = Field(ge=1)
    reason: Reason
    revalidate_at: AwareDatetime | None = None


class ReviewInfo(BaseModel):
    id: UUID
    name: str
    status: str
    revision: int
    active: bool
    license_reference: str | None
    reviewed_by: UUID | None
    reviewed_at: datetime | None
    reason: str | None
    revalidate_at: datetime | None


class PrivateOrganization(ReviewInfo):
    name: str
    representative: str | None
    contact_email: str | None
    contact_number: str | None


class PrivateBranch(ReviewInfo):
    organization_id: UUID
    name: str
    address: str
    phone: str | None
    latitude: float
    longitude: float
    hours: list[Interval]


class PublicBranch(BaseModel):
    id: UUID
    name: str
    address: str
    phone: str | None
    latitude: float
    longitude: float
    is_demo: bool


class MemberInfo(Input):
    user_id: UUID
    role: Literal["staff", "manager"]


class Membership(Input):
    role: Literal["staff", "manager"]
    reason: Reason


class Activation(Input):
    active: bool
    reason: Reason


class History(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    branch_id: UUID | None
    decision: str
    reviewer_id: UUID
    created_at: datetime
    reason: str
    license_reference: str | None
    revalidate_at: datetime | None
