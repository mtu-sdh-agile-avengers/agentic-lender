import datetime
from typing import Annotated

from pydantic import Field, StringConstraints

from src.blockchain.models import AuditCheckStatus
from src.schemas import BaseSchema


class FundingBody(BaseSchema):
    """Body of `POST .../funding` (optional)."""

    reference: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, min_length=1, max_length=140)
        ]
        | None
    ) = Field(None, description="The bank's transfer reference", examples=["SEPA-1042"])


class AuditCheckResponse(BaseSchema):
    """One on-chain audit record of an application, checked against AuditRegistry."""

    event: str
    record_index: int
    tx_hash: str | None
    block_number: int | None
    recorded_at: datetime.datetime
    on_chain_hash: str | None
    stored_hash: str
    current_hash: str | None
    status: AuditCheckStatus


class SettlementVerificationResponse(BaseSchema):
    """`GET .../settlement/verification`: is the application's record still what the chain holds?"""

    settled: bool
    verified: bool
    checked_at: datetime.datetime
    chain_id: int | None
    network: str | None
    registry_address: str | None
    entries: list[AuditCheckResponse]
