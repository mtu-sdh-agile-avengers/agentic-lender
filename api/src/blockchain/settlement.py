"""On-chain settlement of underwriting decisions.

POST /api/v1/loan-applications/{id}/settlement ("Send to Blockchain Settlement" in AL-Web):
    1. read the application and its AI assessment from Firestore
    2. build the decision snapshot from STORED data only, so a retry gives the same text and hash
    3. LedgerService writes it on-chain (idempotent: nothing is written twice)
    4. save the receipt into `loan_applications.chain` (one short Firestore transaction)

The blockchain is never called inside a Firestore transaction: Firestore re-runs a transaction
when two writers collide, which would send the blockchain transactions twice.
"""

import asyncio
from typing import Any

from src.assessments.enums import AssessmentStatus
from src.assessments.models import AssessmentModel
from src.assessments.ports import AssessmentRepositoryPort
from src.auth.models import CurrentUserModel
from src.blockchain.enums import AuditEventType
from src.blockchain.exceptions import SettlementNotReadyError
from src.blockchain.hashing import euro_to_cents, percent_to_bps
from src.blockchain.models import (
    AuditVerificationModel,
    LedgerReceiptModel,
    LoanChainModel,
)
from src.blockchain.service import LedgerService
from src.loan_applications.access import has_view_access
from src.loan_applications.enums import UnderwritingOutcome
from src.loan_applications.exceptions import (
    LoanApplicationAccessError,
    LoanApplicationNotFoundError,
)
from src.loan_applications.models import LoanApplicationModel
from src.loan_applications.ports import LoanApplicationRepositoryPort

# Bump the version if the snapshot layout ever changes: old hashes stay verifiable with old text.
SNAPSHOT_SCHEMA = "agentic-lender/underwriting-decision/v1"

# AL-Core runs as a single replica, so a process-wide lock is enough to stop two clicks on
# "Send to blockchain" from racing between the idempotency check and the write.
_settlement_lock = asyncio.Lock()


def build_decision_snapshot(
    application: LoanApplicationModel, assessment: AssessmentModel
) -> dict[str, Any]:
    """The document whose SHA-256 goes on-chain: the credit memo, the valuation data and the
    underwriter's decision (assignment brief, "Immutable Audit & Decision Registry").

    Built only from stored fields; no "now", no random values. Money in integer cents.
    """
    decision = application.decision
    if decision is None:
        raise ValueError("application has no underwriting decision")

    spec = application.property_spec
    return {
        "schema": SNAPSHOT_SCHEMA,
        "loan_application_id": application.loan_application_id,
        "terms": {
            "loan_amount_cents": euro_to_cents(application.loan_amount),
            "term_months": application.term_years * 12,
            "rate_bps": percent_to_bps(assessment.rate_percent),
            "ltv": application.ltv,
        },
        "property": {
            "county": spec.county,
            "property_type": spec.property_type,
            "ber": spec.ber,
            "floor_area_m2": spec.floor_area_m2,
            "asking_price_cents": euro_to_cents(spec.asking_price),
        },
        "assessment": {
            "assessment_id": assessment.assessment_id,
            "affordability": assessment.affordability,
            "collateral": assessment.collateral,  # includes the valuation model version
            "risk": assessment.risk,
            "ai_decision": (
                assessment.decision.model_dump(mode="json") if assessment.decision else None
            ),
        },
        "underwriter": {
            "outcome": decision.outcome,
            "reason": decision.reason,
            "conditions": decision.conditions,
            "decided_by": decision.decided_by,
            "decided_at": decision.decided_at,
        },
    }


class SettlementService:
    def __init__(
        self,
        applications: LoanApplicationRepositoryPort,
        assessments: AssessmentRepositoryPort,
        ledger: LedgerService,
    ) -> None:
        self._applications = applications
        self._assessments = assessments
        self._ledger = ledger

    async def settle(
        self, current_user: CurrentUserModel, application_id: str
    ) -> LoanApplicationModel:
        """Writes the underwriting decision on-chain and stores the result in `chain`.

        Safe to call again (e.g. after a timeout): nothing already on-chain is written twice.

        Raises:
            LoanApplicationNotFoundError: no such application, or the caller cannot see it.
            LoanApplicationAccessError: the caller is not the assigned bank officer.
            SettlementNotReadyError: no decision or no finished assessment yet.
            BlockchainError: the node or the contract refused (see src.blockchain.exceptions).
        """
        async with _settlement_lock:
            application = await self._get(current_user, application_id)
            if application.bank_officer_id != current_user.uid:
                raise LoanApplicationAccessError(application_id)

            decision = application.decision
            if decision is None:
                raise SettlementNotReadyError(application_id, "no underwriting decision yet")

            assessment = await self._assessment(application)
            snapshot = build_decision_snapshot(application, assessment)

            if decision.outcome == UnderwritingOutcome.APPROVED:
                terms = snapshot["terms"]
                receipt = await self._ledger.approve_and_mint(
                    application_id,
                    borrower_uid=application.borrower_id,
                    officer_uid=decision.decided_by,  # who decided, not who clicked
                    snapshot=snapshot,
                    principal_cents=terms["loan_amount_cents"],
                    apr_bps=terms["rate_bps"],
                    term_months=terms["term_months"],
                )
            else:
                receipt = await self._ledger.record_decision(
                    application_id,
                    AuditEventType.DECLINED,
                    officer_uid=decision.decided_by,
                    snapshot=snapshot,
                )

            # only after the chain accepted it: Firestore keeps pointers to what is on-chain
            return await self._save(application_id, receipt)

    async def verify(
        self, current_user: CurrentUserModel, application_id: str
    ) -> list[AuditVerificationModel]:
        """Re-hashes every stored snapshot and asks AuditRegistry whether it still matches."""
        application = await self._get(current_user, application_id)
        if application.chain is None:
            return []

        results: list[AuditVerificationModel] = []
        for entry in application.chain.audit_entries:
            valid = await self._ledger.verify(
                application_id, entry.record_index, entry.snapshot_json
            )
            results.append(
                AuditVerificationModel(
                    event=entry.event,
                    record_index=entry.record_index,
                    doc_hash=entry.doc_hash,
                    tx_hash=entry.tx.tx_hash if entry.tx else None,
                    valid=valid,
                )
            )
        return results

    # ------------------------------------------------------------------ internal

    async def _get(
        self, current_user: CurrentUserModel, application_id: str
    ) -> LoanApplicationModel:
        application = await self._applications.get_loan_application(application_id)
        if application is None or not has_view_access(current_user, application):
            raise LoanApplicationNotFoundError(application_id)
        return application

    async def _assessment(self, application: LoanApplicationModel) -> AssessmentModel:
        if application.assessment_id is None:
            raise SettlementNotReadyError(application.loan_application_id, "no AI assessment")

        assessment = await self._assessments.get_assessment(
            application.loan_application_id, application.assessment_id
        )
        if assessment is None or assessment.status != AssessmentStatus.DONE:
            raise SettlementNotReadyError(
                application.loan_application_id, "the AI assessment is not finished"
            )
        return assessment

    async def _save(
        self, application_id: str, receipt: LedgerReceiptModel
    ) -> LoanApplicationModel:
        def attach(application: LoanApplicationModel) -> None:
            # pure: Firestore may run this more than once
            if application.chain is None:
                application.chain = LoanChainModel.from_receipt(receipt)
            else:
                application.chain.apply(receipt)

        return await self._applications.update_loan_application(application_id, attach)
