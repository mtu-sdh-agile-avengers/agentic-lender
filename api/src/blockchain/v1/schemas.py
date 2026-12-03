from src.schemas import BaseSchema


class AuditVerificationResponse(BaseSchema):
    """One stored audit snapshot, re-hashed and checked against AuditRegistry."""

    event: str
    record_index: int
    doc_hash: str
    tx_hash: str | None
    valid: bool