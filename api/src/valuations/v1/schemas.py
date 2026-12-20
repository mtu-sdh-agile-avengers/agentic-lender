from typing import Literal, Self

from pydantic import Field, model_validator

from src.loan_applications.enums import BerRating, County, PropertyType
from src.schemas import BaseSchema

# Body ------------------------------------------------------------------------------


class ValuationCreateBody(BaseSchema):
    """Body of `POST /api/v1/valuations` (Fair-Price Checker in AL-Mobile).

    Same rules as `ValuationRequest` of AL-AI Engine, so a bad input gets 422 here and never
    reaches the engine. Prices are in whole euros (not cents): the engine works in euros.
    """

    county: County
    floor_area_m2: float = Field(ge=20, le=600, examples=[110])
    bedrooms: int = Field(ge=1, le=10, examples=[3])
    bathrooms: int = Field(1, ge=0, le=10, examples=[2])
    property_type: PropertyType
    ber: BerRating | None = Field(
        None, description="Omit if the rating is unknown or the property is exempt"
    )

    # optional: without them the engine uses the centroid of the county
    latitude: float | None = Field(None, ge=51.4, le=55.5)
    longitude: float | None = Field(None, ge=-10.6, le=-5.8)

    # optional: the seller's price, to get `comparison` in the answer
    asking_price: float | None = Field(None, gt=0, examples=[350000])

    @model_validator(mode="after")
    def _coordinates_come_in_pairs(self) -> Self:
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("latitude and longitude must be given together")
        return self

    def to_engine_input(self) -> dict:
        """`ValuationRequest` of AL-AI Engine: snake_case field names, enums as strings, no `None`."""
        return self.model_dump(mode="json", by_alias=False, exclude_none=True)


# Response --------------------------------------------------------------------------


class PriceRangeResponse(BaseSchema):
    low: int
    high: int
    basis: str


class AskingPriceComparisonResponse(BaseSchema):
    asking_price: int
    gap_percent: float = Field(description="Positive means above the estimate")
    overvalued: bool = Field(description="True when more than 10% above the estimate")


class ValuationResponse(BaseSchema):
    """Answer of AL-AI Engine (`ValuationResponse`), returned in camelCase."""

    estimate: int = Field(description="Estimated market asking value in EUR")
    range: PriceRangeResponse
    currency: str = "EUR"
    model_version: str
    coordinates_source: Literal["request", "county_centroid"]
    ber_known: bool
    comparison: AskingPriceComparisonResponse | None = None
    disclaimer: str
