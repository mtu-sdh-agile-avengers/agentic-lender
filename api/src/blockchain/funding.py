"""Paying out an approved loan.

POST /api/v1/loan-applications/{id}/funding ("Mark as funded" in AL-Web):
    1. save the payout details in Firestore (once: a retry reuses them)
    2. LedgerService records them on-chain and moves the LoanNote token to Funded (idempotent)
    3. save the receipt and change the application's status to `Funded`

Without a blockchain (CHAIN_* not set) step 2 is skipped. AL-Core moves no money: the bank makes the
transfer, and the officer records it here.
"""

from typing import Any

from src.auth.models import CurrentUserModel
from src.blockchain.exceptions import (
    FundingNotReadyError,
    LedgerNotConfiguredError,
    LoanNoteNotFoundError,
)
from src.blockchain.hashing import euro_to_cents
from src.blockchain.models import LedgerReceiptModel
from src.blockchain.service import LedgerService
from src.blockchain.settlement import settlement_lock
from src.loan_applications.access import has_view_access
from src.loan_applications.enums import LoanApplicationStatus
from src.loan_applications.exceptions import (
    LoanApplicationAccessError,
    LoanApplicationNotFoundError,
)
from src.loan_applications.models import LoanApplicationModel
from src.loan_applications.ports import LoanApplicationRepositoryPort

FUNDING_SCHEMA = "agentic-lender/loan-funding/v1"


def build_funding_snapshot(application: LoanApplicationModel) -> dict[str, Any]:
    """The document whose SHA-256 goes on-chain when the loan is paid out (stored fields only)."""
    funding = application.funding
    if funding is None:
        raise ValueError("application has not been funded")

    return {
        "schema": FUNDING_SCHEMA,
        "loan_application_id": application.loan_application_id,
        "amount_cents": euro_to_cents(funding.amount),
        "reference": funding.reference,
        "funded_by": funding.funded_by,
        "funded_at": funding.funded_at,
    }


class FundingService:
    def __init__(
        self,
        applications: LoanApplicationRepositoryPort,
        ledger: LedgerService | None,
    ) -> None:
        self._applications = applications
        self._ledger = ledger  # None: the blockchain is not configured

    async def fund(
        self, current_user: CurrentUserModel, application_id: str, reference: str | None
    ) -> LoanApplicationModel:
        """Records that the bank paid out the loan. Safe to call again.

        Raises:
            LoanApplicationNotFoundError: no such application, or the caller cannot see it.
            LoanApplicationAccessError: the caller is not the assigned bank officer.
            LoanApplicationStatusChangeError: the application is not approved.
            FundingNotReadyError: the decision has to be sent to the blockchain first.
            BlockchainError: the node or the contract refused; the status has not changed.
        """
        async with settlement_lock:
            application = await self._applications.get_loan_application(application_id)
            if application is None or not has_view_access(current_user, application):
                raise LoanApplicationNotFoundError(application_id)
            if application.bank_officer_id != current_user.uid:
                raise LoanApplicationAccessError(application_id)
            if application.status == LoanApplicationStatus.FUNDED:
                return application  # idempotent

            if (
                application.status == LoanApplicationStatus.UNDERWRITER_APPROVED
                and application.chain is None
                and self._ledger is not None
            ):
                raise FundingNotReadyError(
                    "Send the decision to the blockchain before marking the loan as funded"
                )
            if application.chain is not None and self._ledger is None:
                raise LedgerNotConfiguredError  # its loan note could not follow

            application = await self._applications.update_loan_application(
                application_id,
                lambda app: app.start_funding(
                    bank_officer_id=current_user.uid, reference=reference
                ),
            )
            receipt = await self._record(application)

            def finish(app: LoanApplicationModel) -> None:
                if receipt is not None and app.chain is not None:
                    app.chain.apply(receipt)
                app.finish_funding()

            return await self._applications.update_loan_application(
                application_id, finish
            )

    async def _record(
        self, application: LoanApplicationModel
    ) -> LedgerReceiptModel | None:
        if self._ledger is None or application.chain is None:
            return None
        if (
            application.chain.chain_id != self._ledger.chain_id
            or application.chain.registry_address.lower()
            != self._ledger.registry_address.lower()
        ):
            raise FundingNotReadyError(_SETTLE_AGAIN)
        try:
            return await self._ledger.mark_funded(
                application.loan_application_id,
                officer_uid=application.funding.funded_by,
                snapshot=build_funding_snapshot(application),
            )
        except LoanNoteNotFoundError as exc:
            raise FundingNotReadyError(_SETTLE_AGAIN) from exc


_SETTLE_AGAIN = (
    "The loan note is not on the blockchain AL-Core is connected to. "
    "Send the decision to the blockchain again first"
)
