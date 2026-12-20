"""SettlementService with in-memory Firestore repositories and the fake ledger (no network)."""

import asyncio
import datetime

import pytest

from src.assessments.enums import AssessmentStatus
from src.assessments.models import AssessmentModel
from src.auth.enums import SignInProvider, UserRole
from src.auth.models import CurrentUserModel
from src.blockchain.enums import LoanNoteStatus
from src.blockchain.exceptions import SettlementNotReadyError
from src.blockchain.models import AuditCheckStatus
from src.blockchain.service import LedgerService
from src.blockchain.settlement import SettlementService, build_decision_snapshot
from src.loan_applications.enums import LoanApplicationStatus, UnderwritingOutcome
from src.loan_applications.exceptions import LoanApplicationNotFoundError
from src.loan_applications.models import LoanApplicationModel, UnderwritingDecisionModel

from .fakes import FakeLedger

APP_ID = "app-1"
OFFICER = "officer-uid"
DECIDED_AT = datetime.datetime(2026, 12, 1, 10, 30, tzinfo=datetime.UTC)


def make_application(outcome: UnderwritingOutcome | None) -> LoanApplicationModel:
    application = LoanApplicationModel.model_validate(
        {
            "loan_application_id": APP_ID,
            "borrower_id": "borrower-uid",
            "bank_officer_id": OFFICER,
            "annual_gross_income": 90_000.0,
            "annual_debt_repayments": 3_000.0,
            "deposit": 60_000.0,
            "loan_amount": 300_000.0,
            "term_years": 30,
            "first_time_buyer": True,
            "ltv": 83.33,
            "ltv_group": "from_80_to_90",
            "property_spec": {
                "county": "Cork",
                "floor_area_m2": 110.0,
                "bedrooms": 3,
                "bathrooms": 2,
                "property_type": "Semi-D",
                "asking_price": 360_000.0,
            },
            "status": LoanApplicationStatus.AI_DELIBERATED,
            "assessment_id": "assessment-1",
        }
    )
    if outcome is not None:
        application.decision = UnderwritingDecisionModel(
            outcome=outcome,
            reason="Stable income",
            conditions=[],
            decided_by=OFFICER,
            decided_at=DECIDED_AT,
        )
    return application


class FakeApplications:
    def __init__(self, application: LoanApplicationModel) -> None:
        self.application = application

    async def get_loan_application(self, application_id: str):
        return self.application.model_copy(deep=True)

    async def update_loan_application(self, application_id, mutator):
        updated = self.application.model_copy(deep=True)
        mutator(updated)
        self.application = updated
        return updated


class FakeAssessments:
    def __init__(self, status: AssessmentStatus = AssessmentStatus.DONE) -> None:
        self.assessment = AssessmentModel(
            assessment_id="assessment-1",
            loan_application_id=APP_ID,
            requested_by_id="broker-uid",
            status=status,
            rate_percent=4.25,
            affordability={"dti_percent": 31.2},
            collateral={"estimate": 355_000, "model_version": "avm_v1"},
        )

    async def get_assessment(self, loan_application_id, assessment_id):
        return self.assessment


def officer(uid: str = OFFICER) -> CurrentUserModel:
    return CurrentUserModel(
        uid=uid,
        email=f"{uid}@bank.test",
        sign_in_provider=SignInProvider.PASSWORD_EMAIL,
        role=UserRole.BANK_OFFICER,
    )


def make_settlement(application, assessments=None):
    ledger = FakeLedger()
    applications = FakeApplications(application)
    service = SettlementService(
        applications,
        assessments or FakeAssessments(),
        LedgerService(ledger, note_holder="0xBank", ref_salt="salt"),
    )
    return service, applications, ledger


def test_approval_records_mints_and_saves_pointers():
    service, applications, ledger = make_settlement(
        make_application(UnderwritingOutcome.APPROVED)
    )

    result = asyncio.run(service.settle(officer(), APP_ID))

    assert ledger.sent == ["record", "mintLoan"]
    assert result.chain is not None
    assert result.chain.token_id == 1
    assert result.chain.loan_status is LoanNoteStatus.APPROVED
    assert applications.application.chain == result.chain  # stored in "Firestore"
    # terms on-chain come from the stored application and assessment
    terms = ledger.loans[1]
    assert terms["principal_cents"] == 30_000_000
    assert terms["apr_bps"] == 425
    assert terms["term_months"] == 360


def test_settling_twice_writes_nothing_new():
    service, applications, ledger = make_settlement(
        make_application(UnderwritingOutcome.APPROVED)
    )

    asyncio.run(service.settle(officer(), APP_ID))
    asyncio.run(service.settle(officer(), APP_ID))

    assert ledger.sent == ["record", "mintLoan"]
    assert len(applications.application.chain.audit_entries) == 1
    assert len(applications.application.chain.loan_txs) == 1


def test_decline_is_recorded_without_a_note():
    service, _applications, ledger = make_settlement(
        make_application(UnderwritingOutcome.DECLINED)
    )

    result = asyncio.run(service.settle(officer(), APP_ID))

    assert ledger.sent == ["record"]
    assert result.chain.token_id is None
    assert result.chain.audit_entries[0].event == "declined"


def test_needs_a_decision_and_a_finished_assessment():
    service, _, _ = make_settlement(make_application(None))
    with pytest.raises(SettlementNotReadyError):
        asyncio.run(service.settle(officer(), APP_ID))

    service, _, _ = make_settlement(
        make_application(UnderwritingOutcome.APPROVED),
        FakeAssessments(status=AssessmentStatus.RUNNING),
    )
    with pytest.raises(SettlementNotReadyError):
        asyncio.run(service.settle(officer(), APP_ID))


def test_only_the_assigned_officer_can_settle():
    application = make_application(UnderwritingOutcome.APPROVED)
    application.bank_officer_id = "someone-else"
    service, _, ledger = make_settlement(application)

    # a bank officer who is not assigned cannot even see the application (404)
    with pytest.raises(LoanApplicationNotFoundError):
        asyncio.run(service.settle(officer(), APP_ID))
    assert ledger.sent == []  # nothing reached the chain


def test_snapshot_is_deterministic():
    application = make_application(UnderwritingOutcome.APPROVED)
    assessment = FakeAssessments().assessment

    assert build_decision_snapshot(application, assessment) == build_decision_snapshot(
        application.model_copy(deep=True), assessment.model_copy(deep=True)
    )


def statuses(service) -> list[str]:
    return [e.status for e in asyncio.run(service.verify(officer(), APP_ID)).entries]


def test_verification_before_settlement():
    service, _, _ = make_settlement(make_application(UnderwritingOutcome.APPROVED))

    result = asyncio.run(service.verify(officer(), APP_ID))

    assert result.settled is False
    assert result.verified is False
    assert result.entries == []


def test_verification_of_a_settled_decision():
    service, _, _ = make_settlement(make_application(UnderwritingOutcome.APPROVED))
    asyncio.run(service.settle(officer(), APP_ID))

    result = asyncio.run(service.verify(officer(), APP_ID))

    assert result.settled is True
    assert result.verified is True
    assert result.network == "Local Hardhat chain (development)"
    [entry] = result.entries
    assert entry.status == AuditCheckStatus.VERIFIED
    assert entry.on_chain_hash == entry.stored_hash == entry.current_hash
    assert entry.tx_hash is not None
    assert entry.block_number == 1


def test_verification_detects_a_changed_snapshot():
    service, applications, _ = make_settlement(
        make_application(UnderwritingOutcome.APPROVED)
    )
    asyncio.run(service.settle(officer(), APP_ID))

    entry = applications.application.chain.audit_entries[0]
    # tamper with the copy in "Firestore"
    entry.snapshot_json = entry.snapshot_json.replace("30000000", "30000001")

    assert statuses(service) == [AuditCheckStatus.CHANGED]


def test_verification_detects_a_changed_record():
    """The stored snapshot is untouched, but the application itself was edited afterwards."""
    service, applications, _ = make_settlement(
        make_application(UnderwritingOutcome.APPROVED)
    )
    asyncio.run(service.settle(officer(), APP_ID))
    applications.application.loan_amount = 300_001.0

    result = asyncio.run(service.verify(officer(), APP_ID))

    [entry] = result.entries
    assert entry.status == AuditCheckStatus.CHANGED
    assert entry.stored_hash == entry.on_chain_hash
    assert entry.current_hash != entry.on_chain_hash
    assert result.verified is False


def test_verification_detects_a_changed_decision():
    service, applications, _ = make_settlement(
        make_application(UnderwritingOutcome.APPROVED)
    )
    asyncio.run(service.settle(officer(), APP_ID))
    applications.application.decision.reason = "Edited later"

    assert statuses(service) == [AuditCheckStatus.CHANGED]


def test_verification_of_records_on_another_chain():
    """The local chain was restarted: the pointers in Firestore lead to nothing."""
    service, _, ledger = make_settlement(make_application(UnderwritingOutcome.APPROVED))
    asyncio.run(service.settle(officer(), APP_ID))
    ledger.records.clear()

    assert statuses(service) == [AuditCheckStatus.MISSING]

    ledger.registry_address = "0xRedeployed"
    assert statuses(service) == [AuditCheckStatus.MISSING]


def test_settling_again_on_a_new_deployment_replaces_the_pointers():
    service, applications, ledger = make_settlement(
        make_application(UnderwritingOutcome.APPROVED)
    )
    asyncio.run(service.settle(officer(), APP_ID))

    # a fresh chain with new contracts
    ledger.records.clear()
    ledger.loans.clear()
    ledger.loan_ids.clear()
    ledger.registry_address = "0xRedeployed"
    asyncio.run(service.settle(officer(), APP_ID))

    chain = applications.application.chain
    assert chain.registry_address == "0xRedeployed"
    assert len(chain.audit_entries) == 1
    assert statuses(service) == [AuditCheckStatus.VERIFIED]
