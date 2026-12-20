"""Persistent entities for the MedicineMap modular monolith."""

from datetime import datetime, time
from uuid import UUID

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Time,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import UserDefinedType

from app.db.database import Base


class GeographyPoint(UserDefinedType[str]):
    cache_ok = True

    def __init__(self, geometry: str = "Point", srid: str = "4326") -> None:
        self.geometry = geometry
        self.srid = srid

    def get_col_spec(self, **kw: object) -> str:
        return f"geography({self.geometry},{int(self.srid)})"


class Entity(Base):
    __abstract__ = True

    id: Mapped[UUID] = mapped_column(primary_key=True, server_default=text("gen_random_uuid()"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


verification = Enum(
    "pending",
    "verified",
    "suspended",
    "under_review",
    "rejected",
    "expired",
    name="verification_state",
)
availability = Enum(
    "available", "out_of_stock", "low_stock", "unconfirmed", name="availability_state"
)


class User(Entity):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("email = lower(trim(email)) AND email <> ''"),
        CheckConstraint("NOT platform_suspended OR NOT active"),
    )
    platform_suspended: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))

    email: Mapped[str] = mapped_column(String(320), unique=True)
    memberships: Mapped[list["BranchMembership"]] = relationship(
        back_populates="user", passive_deletes="all"
    )
    password_hash: Mapped[str | None] = mapped_column(String(512))
    active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    is_admin: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    is_demo: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))


class AuthSession(Entity):
    __tablename__ = "auth_sessions"
    __table_args__ = (CheckConstraint("expires_at > created_at"),)

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    token_digest: Mapped[str] = mapped_column(String(128), unique=True)
    csrf_digest: Mapped[str] = mapped_column(String(128))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class VerificationFields:
    license_reference: Mapped[str | None] = mapped_column(String(180))
    reviewed_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decision_reason: Mapped[str | None] = mapped_column(String(500))
    revalidate_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revision: Mapped[int] = mapped_column(Integer, server_default="1")


class Pharmacy(VerificationFields, Entity):
    __tablename__ = "pharmacies"

    branches: Mapped[list["PharmacyBranch"]] = relationship(
        back_populates="pharmacy", passive_deletes="all"
    )

    name: Mapped[str] = mapped_column(String(160))
    representative: Mapped[str | None] = mapped_column(String(160))
    contact_email: Mapped[str | None] = mapped_column(String(320))
    contact_number: Mapped[str | None] = mapped_column(String(40))
    verification_state: Mapped[str] = mapped_column(verification, server_default="pending")
    active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    is_demo: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))


class PharmacyBranch(VerificationFields, Entity):
    __tablename__ = "pharmacy_branches"
    __table_args__ = (
        Index("ix_branch_location", "location", postgresql_using="gist"),
        UniqueConstraint("id", "pharmacy_id"),
    )

    pharmacy_id: Mapped[UUID] = mapped_column(
        ForeignKey("pharmacies.id", ondelete="RESTRICT"), index=True
    )
    pharmacy: Mapped[Pharmacy] = relationship(back_populates="branches")
    memberships: Mapped[list["BranchMembership"]] = relationship(
        back_populates="branch", passive_deletes="all"
    )
    public_id: Mapped[UUID] = mapped_column(unique=True, server_default=text("gen_random_uuid()"))
    name: Mapped[str] = mapped_column(String(160))
    address: Mapped[str] = mapped_column(String(400))
    phone: Mapped[str | None] = mapped_column(String(40))
    location: Mapped[str] = mapped_column(GeographyPoint())
    verification_state: Mapped[str] = mapped_column(verification, server_default="pending")
    active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))


class BranchMembership(Entity):
    can_adjust: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    __tablename__ = "branch_memberships"
    __table_args__ = (UniqueConstraint("user_id", "branch_id"),)

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    branch_id: Mapped[UUID] = mapped_column(
        ForeignKey("pharmacy_branches.id", ondelete="RESTRICT"), index=True
    )
    role: Mapped[str] = mapped_column(Enum("staff", "manager", name="branch_role"))
    user: Mapped[User] = relationship(back_populates="memberships")
    branch: Mapped[PharmacyBranch] = relationship(back_populates="memberships")
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PharmacyVerification(Entity):
    __tablename__ = "pharmacy_verifications"
    __table_args__ = (
        ForeignKeyConstraint(
            ["branch_id", "pharmacy_id"],
            ["pharmacy_branches.id", "pharmacy_branches.pharmacy_id"],
            ondelete="RESTRICT",
        ),
    )

    pharmacy_id: Mapped[UUID] = mapped_column(
        ForeignKey("pharmacies.id", ondelete="RESTRICT"), index=True
    )
    branch_id: Mapped[UUID | None] = mapped_column(index=True)
    reviewer_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    decision: Mapped[str] = mapped_column(verification)
    reason: Mapped[str] = mapped_column(String(500))
    license_reference: Mapped[str | None] = mapped_column(String(180))
    revalidate_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MedicineProduct(Entity):
    recalled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __tablename__ = "medicine_catalog"
    __table_args__ = (
        CheckConstraint("NOT listed OR approval = 'approved'"),
        Index(
            "ix_trgm_generic_name",
            "generic_name",
            postgresql_using="gin",
            postgresql_ops={"generic_name": "gin_trgm_ops"},
        ),
        Index(
            "ix_trgm_brand_name",
            "brand_name",
            postgresql_using="gin",
            postgresql_ops={"brand_name": "gin_trgm_ops"},
        ),
        Index(
            "uq_catalog_identity",
            text("lower(TRIM(BOTH FROM generic_name))"),
            text("lower(TRIM(BOTH FROM COALESCE(brand_name, ''::character varying)))"),
            text("lower(TRIM(BOTH FROM strength))"),
            text("lower(TRIM(BOTH FROM dosage_form))"),
            unique=True,
        ),
    )

    public_id: Mapped[UUID] = mapped_column(unique=True, server_default=text("gen_random_uuid()"))
    generic_name: Mapped[str] = mapped_column(String(160))
    brand_name: Mapped[str | None] = mapped_column(String(160))
    strength: Mapped[str] = mapped_column(String(80))
    dosage_form: Mapped[str] = mapped_column(String(80))
    active_ingredients: Mapped[str | None] = mapped_column(String(500))
    revision: Mapped[int] = mapped_column(Integer, server_default="1")
    classification: Mapped[str | None] = mapped_column(String(100))
    manufacturer: Mapped[str | None] = mapped_column(String(160))
    regulatory_reference: Mapped[str | None] = mapped_column(String(200))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewer_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    aliases: Mapped[list["MedicineAlias"]] = relationship(order_by="MedicineAlias.alias")
    approval: Mapped[str] = mapped_column(
        Enum("draft", "approved", "suspended", name="catalog_approval"), server_default="draft"
    )
    listed: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    is_demo: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))


class MedicineAlias(Entity):
    __tablename__ = "medicine_aliases"
    __table_args__ = (
        UniqueConstraint("product_id", "alias"),
        Index(
            "ix_trgm_alias",
            "alias",
            postgresql_using="gin",
            postgresql_ops={"alias": "gin_trgm_ops"},
        ),
    )

    product_id: Mapped[UUID] = mapped_column(
        ForeignKey("medicine_catalog.id", ondelete="RESTRICT"), index=True
    )
    alias: Mapped[str] = mapped_column(String(180), index=True)


class BranchInventory(Entity):
    unit: Mapped[str | None] = mapped_column(String(32))
    safety_stock: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    __tablename__ = "branch_inventory"
    __table_args__ = (
        Index("ix_inventory_product_branch", "product_id", "branch_id"),
        UniqueConstraint("branch_id", "product_id"),
        CheckConstraint("quantity >= 0"),
        CheckConstraint("low_stock_threshold >= 0"),
    )

    branch_id: Mapped[UUID] = mapped_column(
        ForeignKey("pharmacy_branches.id", ondelete="RESTRICT"), index=True
    )
    product_id: Mapped[UUID] = mapped_column(
        ForeignKey("medicine_catalog.id", ondelete="RESTRICT"), index=True
    )
    tracking_enabled: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    update_source: Mapped[str] = mapped_column(String(32), server_default="legacy")
    version: Mapped[int] = mapped_column(Integer, server_default="1")
    quantity: Mapped[int | None] = mapped_column(Integer)
    low_stock_threshold: Mapped[int] = mapped_column(Integer, server_default="0")
    availability: Mapped[str] = mapped_column(availability)
    reporter_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    reported_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class InventoryHistory(Entity):
    __tablename__ = "inventory_history"

    inventory_id: Mapped[UUID] = mapped_column(
        ForeignKey("branch_inventory.id", ondelete="RESTRICT"), index=True
    )
    tracking_enabled: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    update_source: Mapped[str] = mapped_column(String(32), server_default="legacy")
    version: Mapped[int | None] = mapped_column(Integer)
    quantity: Mapped[int | None] = mapped_column(Integer)
    low_stock_threshold: Mapped[int] = mapped_column(Integer)
    availability: Mapped[str] = mapped_column(availability)
    reporter_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    reported_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class BusinessHours(Entity):
    __tablename__ = "business_hours"
    __table_args__ = (
        UniqueConstraint("branch_id", "weekday", "opens_at"),
        CheckConstraint("weekday BETWEEN 0 AND 6 AND opens_at <> closes_at"),
    )

    branch_id: Mapped[UUID] = mapped_column(
        ForeignKey("pharmacy_branches.id", ondelete="RESTRICT"), index=True
    )
    weekday: Mapped[int] = mapped_column(Integer)
    opens_at: Mapped[time] = mapped_column(Time)
    closes_at: Mapped[time] = mapped_column(Time)


class AccuracyReport(Entity):
    priority: Mapped[str] = mapped_column(String, server_default="normal")
    assignee_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    revision: Mapped[int] = mapped_column(Integer, server_default=text("1"))
    reconfirmation_requested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __tablename__ = "accuracy_reports"
    __table_args__ = (CheckConstraint("num_nonnulls(inventory_id,branch_id)=1"),)
    branch_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("pharmacy_branches.id", ondelete="RESTRICT")
    )

    inventory_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("branch_inventory.id", ondelete="RESTRICT"), index=True
    )
    issue: Mapped[str] = mapped_column(
        Enum(
            "availability_incorrect",
            "details_incorrect",
            "incorrect_hours",
            "incorrect_contact",
            "incorrect_location",
            "other_accuracy",
            name="accuracy_issue",
        )
    )
    state: Mapped[str] = mapped_column(
        Enum("open", "reviewed", "dismissed", "resolved", name="accuracy_state"),
        server_default="open",
    )


class AuditLog(Entity):
    __tablename__ = "audit_logs"
    __table_args__ = (Index("ix_audit_created", "created_at"),)

    actor_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    action: Mapped[str] = mapped_column(String(100))
    reason: Mapped[str | None] = mapped_column(String(500))
    resource_type: Mapped[str] = mapped_column(String(100))
    resource_id: Mapped[UUID] = mapped_column(index=True)


class InventoryImport(Entity):
    __tablename__ = "inventory_imports"
    __table_args__ = (
        CheckConstraint("row_count between 1 and 500"),
        Index("ix_inventory_import_branch", "branch_id", text("created_at DESC")),
    )
    branch_id: Mapped[UUID] = mapped_column(ForeignKey("pharmacy_branches.id"))
    actor_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    digest: Mapped[str] = mapped_column(String(64))
    row_count: Mapped[int] = mapped_column(Integer)
    created_count: Mapped[int] = mapped_column(Integer)
    applied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
