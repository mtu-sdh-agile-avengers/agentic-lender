"""LedgerService against an in-memory fake of both contracts (no node, no web3 needed)."""

import asyncio

import pytest

from src.blockchain.enums import AuditEventType, CloseReason, LoanNoteStatus
from src.blockchain.exceptions import InvalidLoanTransitionError, LoanNoteNotFoundError
from src.blockchain.hashing import application_ref
from src.blockchain.models import LoanChainModel
from src.blockchain.service import LedgerService

from .fakes import FakeLedger

APP_ID = "loan-app-42"
SNAPSHOT = {
    "application_id": APP_ID,
    "decision": "Approved",
    "loan_amount_cents": 30_000_000,
}


def make_service() -> tuple[LedgerService, FakeLedger]:
    ledger = FakeLedger()
    return LedgerService(ledger, note_holder="0xBank", ref_salt="test-salt"), ledger


def approve(service: LedgerService, snapshot=SNAPSHOT):
    return asyncio.run(
        service.approve_and_mint(
            APP_ID,
            borrower_uid="borrower-uid",
            officer_uid="officer-uid",
            snapshot=snapshot,
            principal_cents=30_000_000,
            apr_bps=425,
            term_months=360,
        )
    )


def test_approve_records_then_mints():
    service, ledger = make_service()

    receipt = approve(service)

    assert ledger.sent == ["record", "mintLoan"]
    assert receipt.token_id == 1
    assert receipt.loan_status is LoanNoteStatus.APPROVED
    assert receipt.audit.event == "approved"
    assert receipt.audit.record_index == 0
    assert receipt.loan_tx is not None
    assert ledger.loans[1]["holder"] == "0xBank"
    # the note carries the same hash as the registry record
    assert ledger.loans[1]["audit_hash"].hex() == receipt.audit.doc_hash.removeprefix(
        "0x"
    )


def test_retry_with_same_snapshot_sends_nothing_new():
    service, ledger = make_service()

    first = approve(service)
    second = approve(service)

    assert ledger.sent == ["record", "mintLoan"]  # no duplicates
    assert second.token_id == first.token_id
    assert second.audit.record_index == first.audit.record_index
    assert second.audit.tx is None and second.loan_tx is None


def test_retry_after_failed_mint_reuses_the_record():
    service, ledger = make_service()
    original_mint = ledger.mint_loan

    async def failing_mint(**kwargs):
        raise RuntimeError("node went away")

    ledger.mint_loan = failing_mint
    with pytest.raises(RuntimeError):
        approve(service)
    assert ledger.sent == ["record"]

    ledger.mint_loan = original_mint
    receipt = approve(service)

    assert ledger.sent == ["record", "mintLoan"]  # record was not written twice
    assert receipt.token_id == 1


def test_decline_is_recorded_without_a_note():
    service, ledger = make_service()

    receipt = asyncio.run(
        service.record_decision(
            APP_ID,
            AuditEventType.DECLINED,
            officer_uid="officer-uid",
            snapshot=SNAPSHOT,
        )
    )

    assert ledger.sent == ["record"]
    assert receipt.token_id is None
    assert receipt.audit.event == "declined"


def test_record_decision_refuses_approval():
    service, _ = make_service()
    with pytest.raises(ValueError):
        asyncio.run(
            service.record_decision(
                APP_ID,
                AuditEventType.APPROVED,
                officer_uid="officer-uid",
                snapshot=SNAPSHOT,
            )
        )


def test_full_lifecycle_and_chain_model():
    service, ledger = make_service()

    chain = LoanChainModel.from_receipt(approve(service))
    funded = asyncio.run(
        service.mark_funded(
            APP_ID, officer_uid="officer-uid", snapshot={"transfer": "T-1"}
        )
    )
    chain.apply(funded)
    closed = asyncio.run(
        service.close(
            APP_ID,
            officer_uid="officer-uid",
            snapshot={"repaid": True},
            reason=CloseReason.REPAID,
        )
    )
    chain.apply(closed)

    assert ledger.sent == [
        "record",
        "mintLoan",
        "record",
        "markFunded",
        "record",
        "closeLoan",
    ]
    assert chain.token_id == 1
    assert chain.loan_status is LoanNoteStatus.CLOSED
    assert [e.event for e in chain.audit_entries] == ["approved", "funded", "closed"]
    assert len(chain.loan_txs) == 3


def test_invalid_transition_writes_nothing():
    service, ledger = make_service()
    approve(service)

    with pytest.raises(InvalidLoanTransitionError):
        asyncio.run(
            service.close(APP_ID, officer_uid="officer-uid", snapshot={"repaid": True})
        )

    # no "closed" record was left in the registry for a loan that is not closed
    assert ledger.sent == ["record", "mintLoan"]


def test_lifecycle_needs_a_minted_note():
    service, _ = make_service()
    with pytest.raises(LoanNoteNotFoundError):
        asyncio.run(
            service.mark_funded(APP_ID, officer_uid="officer-uid", snapshot={"t": 1})
        )


def test_cancel_only_before_funding():
    service, _ledger = make_service()
    approve(service)

    receipt = asyncio.run(
        service.cancel(APP_ID, officer_uid="officer-uid", snapshot={"why": "withdrawn"})
    )
    assert receipt.loan_status is LoanNoteStatus.CANCELLED

    with pytest.raises(InvalidLoanTransitionError):
        asyncio.run(
            service.mark_funded(APP_ID, officer_uid="officer-uid", snapshot={"t": 1})
        )


def test_verify_uses_the_stored_text():
    service, _ = make_service()
    receipt = approve(service)
    index, stored = receipt.audit.record_index, receipt.audit.snapshot_json

    assert asyncio.run(service.verify(APP_ID, index, stored)) is True
    tampered = stored.replace("30000000", "30000001")
    assert asyncio.run(service.verify(APP_ID, index, tampered)) is False


def test_refs_are_hashes_not_ids():
    service, ledger = make_service()
    receipt = approve(service)

    assert receipt.application_ref == "0x" + application_ref(APP_ID).hex()
    assert APP_ID not in receipt.application_ref
    assert b"borrower-uid" not in ledger.loans[1]["borrower_ref"]


def test_service_requires_holder_and_salt():
    with pytest.raises(ValueError):
        LedgerService(FakeLedger(), note_holder="", ref_salt="salt")
    with pytest.raises(ValueError):
        LedgerService(FakeLedger(), note_holder="0xBank", ref_salt="")
