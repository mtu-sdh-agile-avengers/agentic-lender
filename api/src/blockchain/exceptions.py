from fastapi import status

from src.exceptions import ApiError


class BlockchainError(ApiError):
    """base exception class for the blockchain ledger"""


class LedgerNotConfiguredError(BlockchainError):
    def __init__(self) -> None:
        super().__init__(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Blockchain ledger is not configured (CHAIN_DEPLOYMENT_FILE, CHAIN_OPERATOR_PRIVATE_KEY)",
        )


class LedgerUnavailableError(BlockchainError):
    def __init__(self, reason: str) -> None:
        super().__init__(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            f"Blockchain node unavailable: {reason}",
        )


class ContractRevertedError(BlockchainError):
    """The contract rejected the call; nothing was written and no gas was spent."""

    def __init__(self, function: str, error_name: str, args: tuple = ()) -> None:
        self.error_name = error_name
        self.error_args = args
        details = f"{error_name}{args}" if args else error_name
        super().__init__(
            status.HTTP_409_CONFLICT, f"{function} rejected by contract: {details}"
        )


class TransactionFailedError(BlockchainError):
    """The transaction was sent but failed or was not mined in time."""

    def __init__(self, tx_hash: str, reason: str) -> None:
        self.tx_hash = tx_hash
        super().__init__(
            status.HTTP_502_BAD_GATEWAY,
            f"Blockchain transaction {tx_hash} failed: {reason}",
        )


class LoanNoteNotFoundError(BlockchainError):
    def __init__(self, application_id: str) -> None:
        super().__init__(
            status.HTTP_404_NOT_FOUND,
            f"No loan note on-chain for loan application {application_id}",
        )


class InvalidLoanTransitionError(BlockchainError):
    def __init__(self, application_id: str, current: str, requested: str) -> None:
        super().__init__(
            status.HTTP_409_CONFLICT,
            f"Loan note of application {application_id} is {current}; cannot become {requested}",
        )


class FundingNotReadyError(BlockchainError):
    def __init__(self, reason: str) -> None:
        super().__init__(status.HTTP_409_CONFLICT, reason)


class SettlementNotReadyError(BlockchainError):
    def __init__(self, application_id: str, reason: str) -> None:
        super().__init__(
            status.HTTP_409_CONFLICT,
            f"Loan application {application_id} cannot be settled on-chain yet: {reason}",
        )
