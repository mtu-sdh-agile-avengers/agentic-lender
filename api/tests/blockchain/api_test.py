"""HTTP layer of the ledger: POST .../settlement, GET .../settlement/verification, configuration."""

import pytest
from google.cloud.firestore_v1 import _helpers

from src.blockchain import dependencies
from src.blockchain.dependencies import get_ledger_gateway, get_settlement_service
from src.blockchain.exceptions import LedgerNotConfiguredError, LedgerUnavailableError
from src.blockchain.service import LedgerService
from src.blockchain.settlement import SettlementService
from src.config import Config
from src.loan_applications.repository import LoanApplicationFirestoreRepository
from tests import fakes

from .fakes import FakeLedger

URL = "/api/v1/loan-applications/app-1/settlement"
HARDHAT_KEY_1 = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"


@pytest.fixture
def store():
    """One decided application, its assessment and an empty fake chain, shared by the requests."""
    applications = fakes.FakeApplications(fakes.application(decided=True))
    ledger = FakeLedger()
    service = SettlementService(
        applications,
        fakes.FakeAssessments(fakes.assessment()),
        LedgerService(ledger, note_holder="0xBank", ref_salt="salt"),
    )
    return {"applications": applications, "ledger": ledger, "service": service}


def overrides(store):
    return {get_settlement_service: lambda: store["service"]}


def test_officer_settles_the_decision(store):
    with fakes.client_as(fakes.OFFICER, overrides(store)) as client:
        response = client.post(URL)

    assert response.status_code == 200
    chain = response.json()["chain"]
    assert chain["chainId"] == 31337
    assert chain["tokenId"] == 1
    assert chain["loanStatus"] == "approved"
    [entry] = chain["auditEntries"]
    assert entry["event"] == "approved"
    assert entry["tx"]["txHash"].startswith("0x")
    assert "snapshotJson" not in entry  # long; kept in Firestore and in the audit pack
    assert store["ledger"].sent == ["record", "mintLoan"]


def test_only_bank_officers_can_settle(store):
    with fakes.client_as(fakes.BROKER, overrides(store)) as client:
        assert client.post(URL).status_code == 403
    assert store["ledger"].sent == []


def test_everyone_on_the_application_can_verify(store):
    with fakes.client_as(fakes.OFFICER, overrides(store)) as client:
        client.post(URL)
    with fakes.client_as(fakes.BORROWER, overrides(store)) as client:
        response = client.get(f"{URL}/verification")

    assert response.status_code == 200
    body = response.json()
    assert body["settled"] is True
    assert body["verified"] is True
    [entry] = body["entries"]
    assert entry["status"] == "verified"
    assert entry["onChainHash"] == entry["storedHash"] == entry["currentHash"]


def test_verification_reports_a_changed_record(store):
    with fakes.client_as(fakes.OFFICER, overrides(store)) as client:
        client.post(URL)
        store["applications"].apps[
            "app-1"
        ].loan_amount += 1  # edited behind AL-Core's back
        body = client.get(f"{URL}/verification").json()

    assert body["verified"] is False
    assert body["entries"][0]["status"] == "changed"


def test_not_settled_yet(store):
    with fakes.client_as(fakes.BROKER, overrides(store)) as client:
        body = client.get(f"{URL}/verification").json()
    assert body == {
        "settled": False,
        "verified": False,
        "checkedAt": body["checkedAt"],
        "chainId": None,
        "network": None,
        "registryAddress": None,
        "entries": [],
    }


def test_chain_pointers_can_be_stored_in_firestore(store):
    """The `chain` dict (IntEnum, datetimes, nested models) encodes and reads back unchanged."""
    with fakes.client_as(fakes.OFFICER, overrides(store)) as client:
        client.post(URL)
    application = store["applications"].apps["app-1"]
    repo = LoanApplicationFirestoreRepository.__new__(
        LoanApplicationFirestoreRepository
    )

    document = repo._to_doc(application)
    _helpers.encode_dict(document)  # raises for types Firestore cannot store
    assert repo._from_doc("app-1", document).chain == application.chain


# --------------------------------------------------------------- configuration


def use_config(monkeypatch, **values):
    """Settings with only `values` for the ledger: no .env file, no CHAIN_* from the shell."""
    for name in Config.model_fields:
        if name.startswith("chain_"):
            monkeypatch.delenv(name.upper(), raising=False)
    monkeypatch.setattr(
        dependencies, "get_config", lambda: Config(_env_file=None, **values)
    )
    get_ledger_gateway.cache_clear()


@pytest.fixture(autouse=True)
def _fresh_gateway():
    get_ledger_gateway.cache_clear()
    yield
    get_ledger_gateway.cache_clear()


def test_not_configured_means_503(monkeypatch):
    use_config(monkeypatch)
    assert get_ledger_gateway() is None
    with pytest.raises(LedgerNotConfiguredError):
        dependencies.get_ledger_service()


def test_missing_deployment_file_means_503_not_500(monkeypatch, tmp_path):
    use_config(
        monkeypatch,
        chain_deployment_file=str(tmp_path / "deployment.31337.json"),
        chain_operator_private_key=HARDHAT_KEY_1,
        chain_note_holder="0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
        chain_ref_salt="salt",
    )
    with pytest.raises(LedgerUnavailableError) as error:
        dependencies.get_ledger_service()
    assert error.value.status_code == 503
