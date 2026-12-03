"""In-memory fake of both contracts for unit tests (no node, no web3)."""

import datetime
import itertools

from src.blockchain.enums import LoanNoteStatus
from src.blockchain.models import ChainTxModel, OnChainRecordModel


class FakeLedger:
    """Follows the same rules as AuditRegistry and LoanNote and counts transactions."""

    chain_id = 31337
    registry_address = "0xRegistry"
    loan_note_address = "0xLoanNote"

    def __init__(self) -> None:
        self.records: dict[bytes, list[OnChainRecordModel]] = {}
        self.loans: dict[int, dict] = {}
        self.loan_ids: dict[bytes, int] = {}
        self.sent: list[str] = []  # names of transactions, in order
        self._blocks = itertools.count(1)

    def _tx(self, name: str) -> ChainTxModel:
        self.sent.append(name)
        block = next(self._blocks)
        return ChainTxModel(
            tx_hash=f"0x{block:064x}", block_number=block, gas_used=100_000
        )

    # AuditRegistry
    async def record(self, application_ref, event, doc_hash, actor_ref):
        recs = self.records.setdefault(application_ref, [])
        recs.append(
            OnChainRecordModel(
                doc_hash=doc_hash,
                actor_ref=actor_ref,
                event_type=event,
                timestamp=datetime.datetime.now(datetime.UTC),
            )
        )
        return len(recs) - 1, self._tx("record")

    async def record_count(self, application_ref):
        return len(self.records.get(application_ref, []))

    async def get_record(self, application_ref, index):
        return self.records[application_ref][index]

    async def verify(self, application_ref, index, doc_hash):
        recs = self.records.get(application_ref, [])
        return index < len(recs) and recs[index].doc_hash == doc_hash

    # LoanNote
    async def mint_loan(self, *, holder, application_ref, **terms):
        assert application_ref not in self.loan_ids, "AlreadyMinted"
        loan_id = len(self.loans) + 1
        self.loans[loan_id] = {
            "holder": holder,
            "status": LoanNoteStatus.APPROVED,
            **terms,
        }
        self.loan_ids[application_ref] = loan_id
        return loan_id, self._tx("mintLoan")

    async def _move(self, loan_id, required, target, name):
        assert self.loans[loan_id]["status"] == required, "InvalidTransition"
        self.loans[loan_id]["status"] = target
        return self._tx(name)

    async def mark_funded(self, loan_id, disbursement_ref):
        return await self._move(
            loan_id, LoanNoteStatus.APPROVED, LoanNoteStatus.FUNDED, "markFunded"
        )

    async def cancel_loan(self, loan_id):
        return await self._move(
            loan_id, LoanNoteStatus.APPROVED, LoanNoteStatus.CANCELLED, "cancelLoan"
        )

    async def close_loan(self, loan_id, reason):
        return await self._move(
            loan_id, LoanNoteStatus.FUNDED, LoanNoteStatus.CLOSED, "closeLoan"
        )

    async def loan_id_of(self, application_ref):
        return self.loan_ids.get(application_ref, 0)

    async def loan_status(self, loan_id):
        return self.loans[loan_id]["status"]
