"""Models returned by the ledger and stored in Firestore under `loan_applications.chain`."""

import datetime
from typing import Any, Self

from pydantic import BaseModel, ConfigDict, Field

from src.blockchain.enums import AuditEventType, LoanNoteStatus



class DeployedContractModel(BaseModel):
    address: str
    abi: list[dict[str, Any]]


class DeploymentModel(BaseModel):
    """Content of `deployment.<chainId>.json`, written by chain/scripts/export-deployment.ts."""

    model_config = ConfigDict(populate_by_name=True)

    chain_id: int = Field(alias="chainId")
    contracts: dict[str, DeployedContractModel]

    @property
    def registry(self) -> DeployedContractModel:
        return self.contracts["AuditRegistry"]

    @property
    def loan_note(self) -> DeployedContractModel:
        return self.contracts["LoanNote"]


# ------------------------------------------------------------------- raw chain data


class ChainTxModel(BaseModel):
    """A mined transaction (taken from its receipt)."""

    tx_hash: str
    block_number: int
    gas_used: int


class OnChainRecordModel(BaseModel):
    """One `AuditRegistry.Record`, as read from the chain."""

    doc_hash: bytes
    actor_ref: bytes
    event_type: AuditEventType
    timestamp: datetime.datetime


# -------------------------------------------------------------- results / Firestore


class AuditEntryModel(BaseModel):
    """One audit record of an application, as kept in Firestore and in the audit pack."""

    event: str  # AuditEventType name in lower case, e.g. "approved"
    record_index: int  # position in AuditRegistry; needed for verify()
    doc_hash: str  # 0x-hex SHA-256 of snapshot_json
    snapshot_json: str  # the exact text that was hashed; keep it, or verification is impossible
    recorded_at: datetime.datetime  # block time
    tx: ChainTxModel | None = None  # None if the record already existed (idempotent retry)


class LedgerReceiptModel(BaseModel):
    """What one LedgerService call did on-chain."""

    chain_id: int
    registry_address: str
    loan_note_address: str
    application_ref: str  # 0x-hex
    audit: AuditEntryModel
    token_id: int | None = None  # LoanNote token, once minted
    loan_status: LoanNoteStatus | None = None
    loan_tx: ChainTxModel | None = None  # mint / fund / cancel / close transaction


class LoanChainModel(BaseModel):
    """`chain` dict of a loan application document: pointers to everything on-chain.

    Build it from the first receipt with `from_receipt()`, then `apply()` every later receipt.
    """

    chain_id: int
    registry_address: str
    loan_note_address: str
    application_ref: str
    token_id: int | None = None
    loan_status: LoanNoteStatus | None = None
    audit_entries: list[AuditEntryModel] = Field(default_factory=list)
    loan_txs: list[ChainTxModel] = Field(default_factory=list)

    @classmethod
    def from_receipt(cls, receipt: LedgerReceiptModel) -> Self:
        chain = cls(
            chain_id=receipt.chain_id,
            registry_address=receipt.registry_address,
            loan_note_address=receipt.loan_note_address,
            application_ref=receipt.application_ref,
        )
        chain.apply(receipt)
        return chain

    def apply(self, receipt: LedgerReceiptModel) -> None:
        if receipt.application_ref != self.application_ref:
            raise ValueError("receipt belongs to another application")

        known = {entry.record_index for entry in self.audit_entries}
        if receipt.audit.record_index not in known:
            self.audit_entries.append(receipt.audit)

        if receipt.token_id is not None:
            self.token_id = receipt.token_id
        if receipt.loan_status is not None:
            self.loan_status = receipt.loan_status
        if receipt.loan_tx is not None:
            self.loan_txs.append(receipt.loan_tx)

class AuditVerificationModel(BaseModel):
    """Result of re-checking one stored snapshot against AuditRegistry."""

    event: str
    record_index: int
    doc_hash: str
    tx_hash: str | None
    valid: bool  # False: the stored snapshot no longer matches the on-chain hash