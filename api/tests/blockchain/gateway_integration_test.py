"""Web3LedgerGateway against real contracts on a local Hardhat node.

Skipped unless a node with the contracts is running (CI starts one in the "Chain" job):

    cd chain && npx hardhat node                       # terminal 1
    cd chain && npm run deploy:local                   # terminal 2
    cd api && CHAIN_IT_DEPLOYMENT_FILE=../chain/deployments/deployment.31337.json \\
        uv run pytest tests/blockchain/gateway_integration_test.py
"""

import asyncio
import os
import uuid

import pytest

from src.blockchain.enums import AuditEventType, LoanNoteStatus
from src.blockchain.exceptions import (
    ContractRevertedError,
    InvalidLoanTransitionError,
    LedgerUnavailableError,
)
from src.blockchain.gateway import Web3LedgerGateway, load_deployment
from src.blockchain.hashing import application_ref
from src.blockchain.service import LedgerService

DEPLOYMENT_FILE = os.environ.get("CHAIN_IT_DEPLOYMENT_FILE", "")
RPC_URL = os.environ.get("CHAIN_IT_RPC_URL", "http://127.0.0.1:8545")

pytestmark = pytest.mark.skipif(
    not DEPLOYMENT_FILE, reason="needs a Hardhat node: set CHAIN_IT_DEPLOYMENT_FILE"
)

# Hardhat's publicly known dev accounts: #0 deploys (admin, also the bank), #1 is AL-Core
BANK = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
CORE_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
NO_ROLE_KEY = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a"  # #2

TERMS = {"principal_cents": 30_000_000, "apr_bps": 390, "term_months": 360}


def gateway(key: str = CORE_KEY, rpc_url: str = RPC_URL) -> Web3LedgerGateway:
    return Web3LedgerGateway(rpc_url, load_deployment(DEPLOYMENT_FILE), key)


def service(key: str = CORE_KEY) -> LedgerService:
    return LedgerService(gateway(key), note_holder=BANK, ref_salt="it-salt")


def new_id() -> str:
    return f"it-{uuid.uuid4()}"  # the node keeps state between runs


def test_status_sees_the_node_and_the_roles():
    status = asyncio.run(gateway().status())
    assert status.ok, status.error
    assert status.chain_id == 31337
    assert status.recorder_role and status.operator_role


def test_approve_mint_retry_verify_and_fund():
    async def scenario():
        ledger = service()
        app_id = new_id()
        snapshot = {
            "schema": "it",
            "loan_application_id": app_id,
            "loan_cents": 30_000_000,
        }

        first = await ledger.approve_and_mint(
            app_id, borrower_uid="b", officer_uid="o", snapshot=snapshot, **TERMS
        )
        assert first.audit.record_index == 0
        assert first.audit.tx is not None
        assert first.token_id is not None and first.token_id > 0
        assert first.loan_status is LoanNoteStatus.APPROVED

        # the same call again (e.g. after a timeout) sends nothing
        again = await ledger.approve_and_mint(
            app_id, borrower_uid="b", officer_uid="o", snapshot=snapshot, **TERMS
        )
        assert again.audit.tx is None and again.loan_tx is None
        assert again.token_id == first.token_id

        assert await ledger.verify(app_id, 0, first.audit.snapshot_json)
        assert not await ledger.verify(app_id, 0, first.audit.snapshot_json + " ")
        record = await ledger.read_record(app_id, 0)
        assert record is not None and record.event_type is AuditEventType.APPROVED
        assert await ledger.read_record(app_id, 1) is None

        with pytest.raises(InvalidLoanTransitionError):
            await ledger.close(app_id, officer_uid="o", snapshot={"closed": True})

        funded = await ledger.mark_funded(
            app_id, officer_uid="o", snapshot={"paid": True}
        )
        assert funded.loan_status is LoanNoteStatus.FUNDED
        assert funded.audit.record_index == 1

    asyncio.run(scenario())


def test_decline_writes_a_record_and_no_note():
    async def scenario():
        ledger = service()
        app_id = new_id()
        receipt = await ledger.record_decision(
            app_id, AuditEventType.DECLINED, officer_uid="o", snapshot={"declined": 1}
        )
        assert receipt.token_id is None
        assert await gateway().loan_id_of(application_ref(app_id)) == 0

    asyncio.run(scenario())


def test_contract_errors_are_decoded():
    async def scenario():
        ledger = service()
        app_id = new_id()
        await ledger.approve_and_mint(
            app_id, borrower_uid="b", officer_uid="o", snapshot={"x": 1}, **TERMS
        )
        with pytest.raises(ContractRevertedError) as error:
            await gateway().mint_loan(
                holder=BANK,
                application_ref=application_ref(app_id),
                borrower_ref=b"\x01" * 32,
                audit_hash=b"\x02" * 32,
                **TERMS,
            )
        assert error.value.error_name == "AlreadyMinted"

    asyncio.run(scenario())


def test_a_wallet_without_roles_is_a_server_problem_not_a_conflict():
    with pytest.raises(LedgerUnavailableError) as error:
        asyncio.run(
            service(NO_ROLE_KEY).record_decision(
                new_id(), AuditEventType.DECLINED, officer_uid="o", snapshot={"y": 1}
            )
        )
    assert error.value.status_code == 503


def test_unreachable_node():
    down = gateway(rpc_url="http://127.0.0.1:9")
    assert not asyncio.run(down.status()).reachable
    with pytest.raises(LedgerUnavailableError):
        asyncio.run(down.record_count(b"\x01" * 32))
