from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from loguru import logger

from src.assessments.repository import AssessmentFirestoreRepository
from src.blockchain.exceptions import LedgerNotConfiguredError
from src.blockchain.gateway import Web3LedgerGateway, load_deployment
from src.blockchain.service import LedgerService
from src.blockchain.settlement import SettlementService
from src.config import get_config
from src.firebase.dependencies import FirestoreDep
from src.loan_applications.repository import LoanApplicationFirestoreRepository


@lru_cache  # one gateway per process: it owns the nonce lock of the AL-Core wallet
def get_ledger_gateway() -> Web3LedgerGateway | None:
    """Returns the gateway, or None if the blockchain is not configured (AL-Core still starts)."""
    config = get_config()
    private_key = config.chain_operator_private_key.get_secret_value()

    if not (config.chain_deployment_file and private_key):
        logger.warning("Blockchain ledger is not configured; on-chain settlement is disabled")
        return None

    deployment = load_deployment(config.chain_deployment_file)
    gateway = Web3LedgerGateway(
        config.chain_rpc_url,
        deployment,
        private_key,
        tx_timeout=config.chain_tx_timeout_seconds,
    )
    logger.debug(
        f"Blockchain ledger: chain={deployment.chain_id}, registry={gateway.registry_address}, "
        f"loan_note={gateway.loan_note_address}, operator={gateway.operator_address}"
    )
    return gateway


def get_ledger_service() -> LedgerService:
    gateway = get_ledger_gateway()
    if gateway is None:
        raise LedgerNotConfiguredError

    config = get_config()
    return LedgerService(
        gateway,
        note_holder=config.chain_note_holder,
        ref_salt=config.chain_ref_salt.get_secret_value(),
    )


LedgerServiceDep = Annotated[LedgerService, Depends(get_ledger_service)]


def get_settlement_service(db: FirestoreDep, ledger: LedgerServiceDep) -> SettlementService:
    return SettlementService(
        LoanApplicationFirestoreRepository(db),
        AssessmentFirestoreRepository(db),
        ledger,
    )


SettlementServiceDep = Annotated[SettlementService, Depends(get_settlement_service)]
