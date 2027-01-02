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
import datetime
import json
from typing import Any

from src.assessments.enums import AssessmentStatus
from src.assessments.models import AssessmentModel
from src.assessments.ports import AssessmentRepositoryPort
from src.auth.models import CurrentUserModel
from src.blockchain.enums import AuditEventType
from src.blockchain.exceptions import SettlementNotReadyError
from src.blockchain.hashing import (
    doc_hash,
    euro_to_cents,
    percent_to_bps,
    sha256_text,
    to_hex,
)
from src.blockchain.models import (
    AuditCheckModel,
    AuditCheckStatus,
    AuditEntryModel,
    LedgerReceiptModel,
    LoanChainModel,
    SettlementVerificationModel,
    network_name,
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

# events whose snapshot is the underwriting decision (build_decision_snapshot)
_DECISION_EVENTS = {
    AuditEventType.APPROVED.name.lower(),
    AuditEventType.CONDITIONALLY_APPROVED.name.lower(),
    AuditEventType.DECLINED.name.lower(),
}

# AL-Core runs as a single replica, so a process-wide lock is enough to stop two clicks on
# "Send to blockchain" (or "Mark as funded") from racing between the idempotency check and the write.
settlement_lock = asyncio.Lock()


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
                assessment.decision.model_dump(mode="json")
                if assessment.decision
                else None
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
        async with settlement_lock:
            application = await self._get(current_user, application_id)
            if application.bank_officer_id != current_user.uid:
                raise LoanApplicationAccessError(application_id)

            decision = application.decision
            if decision is None:
                raise SettlementNotReadyError(
                    application_id, "no underwriting decision yet"
                )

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
    ) -> SettlementVerificationModel:
        """Checks every on-chain record of the application three ways.

        For each record kept in `chain.audit_entries`:
            * the hash in AuditRegistry (the source of truth),
            * the SHA-256 of the snapshot text stored next to it in Firestore,
            * for decisions and payouts, the SHA-256 of the snapshot rebuilt from the record AS IT IS NOW,
              so a later edit of the application, the assessment or the decision shows up.
        """
        application = await self._get(current_user, application_id)
        now = datetime.datetime.now(datetime.UTC)
        chain = application.chain
        if chain is None:
            return SettlementVerificationModel(
                settled=False, verified=False, checked_at=now
            )

        # records written to another deployment (e.g. a local chain that was restarted) cannot
        # be found on this one
        same_deployment = (
            chain.chain_id == self._ledger.chain_id
            and chain.registry_address.lower() == self._ledger.registry_address.lower()
        )

        entries: list[AuditCheckModel] = []
        for entry in chain.audit_entries:
            on_chain = (
                await self._ledger.read_record(application_id, entry.record_index)
                if same_deployment
                else None
            )
            on_chain_hash = to_hex(on_chain.doc_hash) if on_chain else None
            stored_hash = to_hex(sha256_text(entry.snapshot_json))
            current_hash = await self._current_hash(application, entry)

            if on_chain_hash is None:
                status = AuditCheckStatus.MISSING
            elif stored_hash == on_chain_hash and current_hash in (None, on_chain_hash):
                status = AuditCheckStatus.VERIFIED
            else:
                status = AuditCheckStatus.CHANGED

            entries.append(
                AuditCheckModel(
                    event=entry.event,
                    record_index=entry.record_index,
                    tx_hash=entry.tx.tx_hash if entry.tx else None,
                    block_number=entry.tx.block_number if entry.tx else None,
                    recorded_at=entry.recorded_at,
                    on_chain_hash=on_chain_hash,
                    stored_hash=stored_hash,
                    current_hash=current_hash,
                    status=status,
                )
            )

        return SettlementVerificationModel(
            settled=True,
            verified=bool(entries)
            and all(e.status == AuditCheckStatus.VERIFIED for e in entries),
            checked_at=now,
            chain_id=chain.chain_id,
            network=network_name(chain.chain_id),
            registry_address=chain.registry_address,
            entries=entries,
        )

    async def _current_hash(
        self, application: LoanApplicationModel, entry: AuditEntryModel
    ) -> str | None:
        """SHA-256 of the decision or funding snapshot rebuilt from the stored data as it is now.

        None for other events. If the decision or its assessment can no
        longer be read, the record has changed: the hash of an empty snapshot is returned,
        which never matches.
        """
        if entry.event == AuditEventType.FUNDED.name.lower():
            # imported here: funding.py uses this module
            from src.blockchain.funding import build_funding_snapshot

            if application.funding is None:
                return to_hex(sha256_text(""))
            return to_hex(doc_hash(build_funding_snapshot(application)))
        if entry.event not in _DECISION_EVENTS:
            return None
        try:
            assessment_id = json.loads(entry.snapshot_json)["assessment"][
                "assessment_id"
            ]
        except ValueError, KeyError, TypeError:
            assessment_id = application.assessment_id
        assessment = (
            await self._assessments.get_assessment(
                application.loan_application_id, assessment_id
            )
            if assessment_id
            else None
        )
        if application.decision is None or assessment is None:
            return to_hex(sha256_text(""))
        return to_hex(doc_hash(build_decision_snapshot(application, assessment)))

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
            raise SettlementNotReadyError(
                application.loan_application_id, "no AI assessment"
            )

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
            chain = application.chain
            if chain is None or not chain.same_deployment(receipt):
                # first settlement, or the contracts were redeployed (a restarted local chain):
                # the old pointers lead nowhere, so they are replaced
                application.chain = LoanChainModel.from_receipt(receipt)
            else:
                chain.apply(receipt)

        return await self._applications.update_loan_application(application_id, attach)
