"""POST .../funding: paying out an approved loan, with and without a blockchain."""

import asyncio

import pytest

from src.blockchain import dependencies
from src.blockchain.dependencies import get_funding_service, get_ledger_gateway
from src.blockchain.enums import LoanNoteStatus
from src.blockchain.exceptions import LedgerUnavailableError
from src.blockchain.funding import FundingService
from src.blockchain.models import AuditCheckStatus
from src.blockchain.service import LedgerService
from src.blockchain.settlement import SettlementService
from tests import fakes

from .fakes import FakeLedger

URL = "/api/v1/loan-applications/app-1/funding"


class Store:
    """An approved application and a fake chain shared by both services."""

    def __init__(self, *, settled: bool = True, decided: bool = True) -> None:
        self.applications = fakes.FakeApplications(fakes.application(decided=decided))
        self.chain = FakeLedger()
        self.ledger = LedgerService(self.chain, note_holder="0xBank", ref_salt="salt")
        self.settlement = SettlementService(
            self.applications, fakes.FakeAssessments(fakes.assessment()), self.ledger
        )
        self.funding = FundingService(self.applications, self.ledger)
        if settled:
            asyncio.run(self.settlement.settle(fakes.user(fakes.OFFICER), "app-1"))

    @property
    def app(self):
        return self.applications.apps["app-1"]

    def post(self, uid: str = fakes.OFFICER, json: dict | None = None):
        with fakes.client_as(
            uid, {get_funding_service: lambda: self.funding}
        ) as client:
            return client.post(URL, json=json)


def test_officer_marks_a_settled_loan_as_funded():
    store = Store()

    response = store.post(json={"reference": " SEPA-1042 "})

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "Funded"
    assert body["statusHistory"][-1]["status"] == "Funded"
    assert body["statusHistory"][-1]["changedById"] == fakes.OFFICER
    assert body["funding"]["amount"] == 300_000
    assert body["funding"]["reference"] == "SEPA-1042"
    assert body["chain"]["loanStatus"] == "funded"
    assert [e["event"] for e in body["chain"]["auditEntries"]] == ["approved", "funded"]
    assert store.chain.sent == ["record", "mintLoan", "record", "markFunded"]


def test_funding_twice_changes_nothing():
    store = Store()
    first = store.post().json()
    second = store.post(json={"reference": "another"})

    assert second.status_code == 200
    assert second.json() == first
    assert store.chain.sent == ["record", "mintLoan", "record", "markFunded"]


def test_a_retry_after_a_failed_transaction_reuses_the_first_payout():
    store = Store()
    mark_funded = store.chain.mark_funded

    async def broken(*args):
        raise LedgerUnavailableError("timeout")

    store.chain.mark_funded = broken
    assert store.post(json={"reference": "SEPA-1"}).status_code == 503
    assert store.app.status == "Underwriter Approved"  # not funded yet

    store.chain.mark_funded = mark_funded
    response = store.post(json={"reference": "SEPA-2"})

    assert response.json()["status"] == "Funded"
    assert response.json()["funding"]["reference"] == "SEPA-1"
    # the audit record of the first attempt is reused, not written again
    assert store.chain.sent == ["record", "mintLoan", "record", "markFunded"]


def test_the_payout_is_part_of_the_verification():
    store = Store()
    store.post()
    verify = store.settlement.verify(fakes.user(fakes.OFFICER), "app-1")
    result = asyncio.run(verify)
    assert result.verified is True
    assert [e.event for e in result.entries] == ["approved", "funded"]

    store.app.funding.amount += 1
    result = asyncio.run(store.settlement.verify(fakes.user(fakes.OFFICER), "app-1"))
    assert [e.status for e in result.entries] == [
        AuditCheckStatus.VERIFIED,
        AuditCheckStatus.CHANGED,
    ]


def test_the_decision_goes_on_chain_first():
    store = Store(settled=False)
    response = store.post()

    assert response.status_code == 409
    assert "Send the decision to the blockchain" in response.json()["detail"]
    assert store.app.funding is None


def test_a_loan_note_from_another_deployment_has_to_be_settled_again():
    store = Store()
    store.chain.registry_address = "0xRedeployed"

    assert store.post().status_code == 409
    assert store.app.status == "Underwriter Approved"


def test_without_a_blockchain_only_the_status_changes():
    store = Store(settled=False)
    store.funding = FundingService(store.applications, None)

    body = store.post().json()

    assert body["status"] == "Funded"
    assert body["chain"] is None


def test_a_loan_on_chain_is_not_funded_while_the_blockchain_is_off():
    store = Store()
    store.funding = FundingService(store.applications, None)

    assert store.post().status_code == 503
    assert store.app.status == "Underwriter Approved"


def test_only_an_approved_loan_can_be_funded():
    store = Store(settled=False, decided=False)
    response = store.post()

    assert response.status_code == 409
    assert store.app.funding is None


@pytest.mark.parametrize(
    "uid, status",
    [(fakes.BROKER, 403), (fakes.BORROWER, 403), (fakes.OTHER_OFFICER, 404)],
)
def test_only_the_assigned_officer_funds(uid, status):
    store = Store()
    assert store.post(uid).status_code == status
    assert store.chain.loans[1]["status"] == LoanNoteStatus.APPROVED


def test_blank_reference_is_refused():
    assert Store().post(json={"reference": "  "}).status_code == 422


def test_service_without_configuration_has_no_ledger(monkeypatch):
    monkeypatch.setattr(dependencies, "get_ledger_gateway", lambda: None)
    monkeypatch.setattr(
        dependencies, "LoanApplicationFirestoreRepository", lambda db: None
    )
    get_ledger_gateway.cache_clear()
    assert get_funding_service(db=None)._ledger is None
