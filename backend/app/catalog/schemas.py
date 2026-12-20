from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Ingredient = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
Classification = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
Reference = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Alias = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]
ReviewState = Literal["draft", "approved", "suspended"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ProductInput(Input):
    generic_name: Name
    brand_name: Name | None = None
    strength: Short
    dosage_form: Short
    active_ingredients: Ingredient
    classification: Classification
    manufacturer: Name | None = None
    regulatory_reference: Reference | None = None


class ProductPatch(Input):
    expected_revision: int | None = Field(default=None, strict=True, gt=0)
    generic_name: Name | None = None
    brand_name: Name | None = None
    strength: Short | None = None
    dosage_form: Short | None = None
    active_ingredients: Ingredient | None = None
    classification: Classification | None = None
    manufacturer: Name | None = None
    regulatory_reference: Reference | None = None


class Review(Input):
    expected_revision: int = Field(ge=1)
    listed: bool
    reason: Ingredient
    verified_optional_fields: bool = False


class Archive(Input):
    expected_revision: int | None = Field(default=None, strict=True, gt=0)
    reason: Ingredient


class Aliases(Input):
    expected_revision: int | None = Field(default=None, strict=True, gt=0)
    aliases: list[Alias] = Field(max_length=50)


class Product(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    generic_name: str
    brand_name: str | None
    strength: str
    dosage_form: str
    active_ingredients: str | None
    classification: str | None
    manufacturer: str | None
    regulatory_reference: str | None
    is_demo: bool


class AdminProduct(Product):
    recalled_at: datetime | None
    revision: int
    public_id: UUID
    approval: ReviewState
    listed: bool
    reviewed_at: datetime | None
    reviewer_id: UUID | None
    archived_at: datetime | None
    aliases: list[str]


class Page[T](BaseModel):
    items: list[T]
    page: int
    page_size: int
    has_more: bool


class Suggestions(BaseModel):
    spelling_suggestions: list[str]
