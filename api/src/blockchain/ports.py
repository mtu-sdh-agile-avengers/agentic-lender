from typing import Protocol

from src.blockchain.enums import AuditEventType, CloseReason, LoanNoteStatus
from src.blockchain.models import ChainTxModel, OnChainRecordModel


class LedgerGatewayPort(Protocol):
    """Everything AL-Core needs from the two contracts.

    Write methods send one transaction each, wait for its receipt and raise if it failed;
    read methods are free calls.
    """

    @property
    def chain_id(self) -> int: ...
    @property
    def registry_address(self) -> str: ...
    @property
    def loan_note_address(self) -> str: ...

    # AuditRegistry
    async def record(
        self,
        application_ref: bytes,
        event: AuditEventType,
        doc_hash: bytes,
        actor_ref: bytes,
    ) -> tuple[int, ChainTxModel]: ...
    async def record_count(self, application_ref: bytes) -> int: ...
    async def get_record(
        self, application_ref: bytes, index: int
    ) -> OnChainRecordModel: ...
    async def verify(
        self, application_ref: bytes, index: int, doc_hash: bytes
    ) -> bool: ...

    # LoanNote
    async def mint_loan(
        self,
        *,
        holder: str,
        application_ref: bytes,
        borrower_ref: bytes,
        audit_hash: bytes,
        principal_cents: int,
        apr_bps: int,
        term_months: int,
    ) -> tuple[int, ChainTxModel]: ...
    async def mark_funded(
        self, loan_id: int, disbursement_ref: bytes
    ) -> ChainTxModel: ...
    async def cancel_loan(self, loan_id: int) -> ChainTxModel: ...
    async def close_loan(self, loan_id: int, reason: CloseReason) -> ChainTxModel: ...
    async def loan_id_of(self, application_ref: bytes) -> int: ...
    async def loan_status(self, loan_id: int) -> LoanNoteStatus: ...
