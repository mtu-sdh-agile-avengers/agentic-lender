"""What AL-Core does on-chain at each step of the loan lifecycle.

| Underwriter action      | Method                  | On-chain                                  |
|-------------------------|-------------------------|-------------------------------------------|
| Approve                 | approve_and_mint()      | record(Approved) + mintLoan               |
| Conditionally approve   | record_decision()       | record(ConditionallyApproved)             |
| Decline                 | record_decision()       | record(Declined)                          |
| Mark as funded          | mark_funded()           | record(Funded) + markFunded               |
| Cancel before funding   | cancel()                | record(Cancelled) + cancelLoan            |
| Close (repaid)          | close()                 | record(Closed) + closeLoan                |

Every method is safe to retry with the SAME snapshot: a record with the same event and hash
is not written twice, a note is not minted twice, and a loan already in the target status
is not changed again. So build the snapshot once, store it (e.g. in Firestore) and reuse it on
a retry; a rebuilt snapshot with a new timestamp would be a new document with a new hash.

The service returns `LedgerReceiptModel`s; the caller stores them in Firestore
(`LoanChainModel.from_receipt()` / `.apply()`), always AFTER the call has succeeded.
"""

from collections.abc import Mapping
from typing import Any

from src.blockchain.enums import AuditEventType, CloseReason, LoanNoteStatus
from src.blockchain.exceptions import InvalidLoanTransitionError, LoanNoteNotFoundError
from src.blockchain.hashing import (
    application_ref,
    canonical_json,
    from_hex,
    person_ref,
    sha256_text,
    to_hex,
)
from src.blockchain.models import (
    AuditEntryModel,
    ChainTxModel,
    LedgerReceiptModel,
    OnChainRecordModel,
)
from src.blockchain.ports import LedgerGatewayPort

# event -> (status the note must have now, status it gets)
_TRANSITIONS: dict[AuditEventType, tuple[LoanNoteStatus, LoanNoteStatus]] = {
    AuditEventType.FUNDED: (LoanNoteStatus.APPROVED, LoanNoteStatus.FUNDED),
    AuditEventType.CANCELLED: (LoanNoteStatus.APPROVED, LoanNoteStatus.CANCELLED),
    AuditEventType.CLOSED: (LoanNoteStatus.FUNDED, LoanNoteStatus.CLOSED),
}


class LedgerService:
    def __init__(
        self, ledger: LedgerGatewayPort, *, note_holder: str, ref_salt: str
    ) -> None:
        if not note_holder:
            raise ValueError("note_holder (CHAIN_NOTE_HOLDER) is required")
        if not ref_salt:
            raise ValueError("ref_salt (CHAIN_REF_SALT) is required")
        self._ledger = ledger
        self._holder = note_holder
        self._salt = ref_salt

    # --------------------------------------------------------------------- decisions

    async def approve_and_mint(
        self,
        application_id: str,
        *,
        borrower_uid: str,
        officer_uid: str,
        snapshot: Mapping[str, Any],
        principal_cents: int,
        apr_bps: int,
        term_months: int,
    ) -> LedgerReceiptModel:
        """Final approval: records the decision, then issues the loan note to the bank."""
        ref = application_ref(application_id)
        audit = await self._record_once(
            ref, AuditEventType.APPROVED, officer_uid, snapshot
        )

        token_id = await self._ledger.loan_id_of(ref)
        mint_tx: ChainTxModel | None = None
        if token_id == 0:
            token_id, mint_tx = await self._ledger.mint_loan(
                holder=self._holder,
                application_ref=ref,
                borrower_ref=person_ref(borrower_uid, self._salt),
                audit_hash=from_hex(audit.doc_hash),
                principal_cents=principal_cents,
                apr_bps=apr_bps,
                term_months=term_months,
            )

        return self._receipt(
            ref,
            audit,
            token_id=token_id,
            loan_status=await self._ledger.loan_status(token_id),
            loan_tx=mint_tx,
        )

    async def record_decision(
        self,
        application_id: str,
        outcome: AuditEventType,
        *,
        officer_uid: str,
        snapshot: Mapping[str, Any],
    ) -> LedgerReceiptModel:
        """Decline or conditional approval: recorded in the registry, no loan note."""
        if outcome not in (
            AuditEventType.DECLINED,
            AuditEventType.CONDITIONALLY_APPROVED,
        ):
            raise ValueError(
                "record_decision() is for Declined / ConditionallyApproved; "
                "use approve_and_mint() or the lifecycle methods for the rest"
            )
        ref = application_ref(application_id)
        audit = await self._record_once(ref, outcome, officer_uid, snapshot)
        return self._receipt(ref, audit)

    # --------------------------------------------------------------------- lifecycle

    async def mark_funded(
        self, application_id: str, *, officer_uid: str, snapshot: Mapping[str, Any]
    ) -> LedgerReceiptModel:
        """The bank disbursed the money. The snapshot should describe the disbursement
        (amount, date, transfer reference); its hash is also used as disbursementRef."""
        return await self._transition(
            application_id, AuditEventType.FUNDED, officer_uid, snapshot
        )

    async def cancel(
        self, application_id: str, *, officer_uid: str, snapshot: Mapping[str, Any]
    ) -> LedgerReceiptModel:
        """An approved loan will never be disbursed (offer withdrawn or expired)."""
        return await self._transition(
            application_id, AuditEventType.CANCELLED, officer_uid, snapshot
        )

    async def close(
        self,
        application_id: str,
        *,
        officer_uid: str,
        snapshot: Mapping[str, Any],
        reason: CloseReason = CloseReason.REPAID,
    ) -> LedgerReceiptModel:
        """A funded loan was repaid or refinanced."""
        return await self._transition(
            application_id, AuditEventType.CLOSED, officer_uid, snapshot, reason
        )

    # ------------------------------------------------------------------ verification

    async def verify(
        self, application_id: str, record_index: int, snapshot_json: str
    ) -> bool:
        """True if `snapshot_json` (from Firestore or the audit pack) is exactly what was
        recorded. Hashes the stored text itself, never a re-serialized version of it."""
        return await self._ledger.verify(
            application_ref(application_id), record_index, sha256_text(snapshot_json)
        )

    async def read_record(
        self, application_id: str, record_index: int
    ) -> OnChainRecordModel | None:
        """The record as stored in AuditRegistry, or None if it does not exist there."""
        ref = application_ref(application_id)
        if record_index >= await self._ledger.record_count(ref):
            return None
        return await self._ledger.get_record(ref, record_index)

    @property
    def chain_id(self) -> int:
        return self._ledger.chain_id

    @property
    def registry_address(self) -> str:
        return self._ledger.registry_address

    # ---------------------------------------------------------------------- internal

    async def _transition(
        self,
        application_id: str,
        event: AuditEventType,
        officer_uid: str,
        snapshot: Mapping[str, Any],
        reason: CloseReason = CloseReason.REPAID,
    ) -> LedgerReceiptModel:
        ref = application_ref(application_id)
        token_id = await self._ledger.loan_id_of(ref)
        if token_id == 0:
            raise LoanNoteNotFoundError(application_id)

        required, target = _TRANSITIONS[event]
        current = await self._ledger.loan_status(token_id)

        # Checked BEFORE anything is written: an invalid transition must not leave a
        # "Closed" record in the registry for a loan that is not closed.
        if current not in (required, target):
            raise InvalidLoanTransitionError(application_id, current.name, target.name)

        audit = await self._record_once(ref, event, officer_uid, snapshot)

        loan_tx: ChainTxModel | None = None
        if current != target:  # equal on a retry: already done
            match event:
                case AuditEventType.FUNDED:
                    loan_tx = await self._ledger.mark_funded(
                        token_id, from_hex(audit.doc_hash)
                    )
                case AuditEventType.CANCELLED:
                    loan_tx = await self._ledger.cancel_loan(token_id)
                case AuditEventType.CLOSED:
                    loan_tx = await self._ledger.close_loan(token_id, reason)

        return self._receipt(
            ref, audit, token_id=token_id, loan_status=target, loan_tx=loan_tx
        )

    async def _record_once(
        self,
        ref: bytes,
        event: AuditEventType,
        officer_uid: str,
        snapshot: Mapping[str, Any],
    ) -> AuditEntryModel:
        """Writes a registry record unless the same event with the same hash already exists."""
        snapshot_json = canonical_json(snapshot)
        digest = sha256_text(snapshot_json)

        # an application has a handful of records and reads are free, so a scan is fine
        for index in range(await self._ledger.record_count(ref)):
            existing = await self._ledger.get_record(ref, index)
            if existing.event_type == event and existing.doc_hash == digest:
                return self._audit_entry(
                    event, index, digest, snapshot_json, existing.timestamp
                )

        index, tx = await self._ledger.record(
            ref, event, digest, person_ref(officer_uid, self._salt)
        )
        written = await self._ledger.get_record(
            ref, index
        )  # block time of the new record
        return self._audit_entry(
            event, index, digest, snapshot_json, written.timestamp, tx
        )

    @staticmethod
    def _audit_entry(
        event: AuditEventType,
        index: int,
        digest: bytes,
        snapshot_json: str,
        recorded_at: Any,
        tx: ChainTxModel | None = None,
    ) -> AuditEntryModel:
        return AuditEntryModel(
            event=event.name.lower(),
            record_index=index,
            doc_hash=to_hex(digest),
            snapshot_json=snapshot_json,
            recorded_at=recorded_at,
            tx=tx,
        )

    def _receipt(
        self,
        ref: bytes,
        audit: AuditEntryModel,
        *,
        token_id: int | None = None,
        loan_status: LoanNoteStatus | None = None,
        loan_tx: ChainTxModel | None = None,
    ) -> LedgerReceiptModel:
        return LedgerReceiptModel(
            chain_id=self._ledger.chain_id,
            registry_address=self._ledger.registry_address,
            loan_note_address=self._ledger.loan_note_address,
            application_ref=to_hex(ref),
            audit=audit,
            token_id=token_id,
            loan_status=loan_status,
            loan_tx=loan_tx,
        )
