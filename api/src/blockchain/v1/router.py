from fastapi import APIRouter, Request

from src.auth.dependencies import AnyRoleDep, BankOfficerDep
from src.blockchain.dependencies import FundingServiceDep, SettlementServiceDep
from src.blockchain.v1.schemas import FundingBody, SettlementVerificationResponse
from src.loan_applications.v1.schemas import LoanApplicationResponse
from src.rate_limiting import limiter

router = APIRouter(
    prefix="/api/v1/loan-applications",
    tags=["blockchain"],
)


# POST /api/v1/loan-applications/{loan_application_id}/settlement
@router.post(
    "/{loan_application_id}/settlement",
    response_model=LoanApplicationResponse,
    description=(
        "Writes the underwriting decision on-chain: an audit record in AuditRegistry and, "
        "for an approval, a LoanNote token. Only the assigned bank officer. Safe to repeat."
    ),
)
@limiter.limit("10/minute")
async def settle_loan_application(
    request: Request,
    loan_application_id: str,
    current_user: BankOfficerDep,
    service: SettlementServiceDep,
):
    application = await service.settle(current_user, loan_application_id)
    return LoanApplicationResponse.from_model(application)


# POST /api/v1/loan-applications/{loan_application_id}/funding
@router.post(
    "/{loan_application_id}/funding",
    response_model=LoanApplicationResponse,
    description=(
        "Records that the bank paid out an approved loan: the status becomes `Funded`, an audit record goes to "
        "AuditRegistry and the LoanNote token is marked as funded. AL-Core moves no money itself. Only the "
        "assigned bank officer, after the decision was sent to the blockchain (409 before that; not needed when "
        "the blockchain is switched off). Safe to repeat."
    ),
)
@limiter.limit("10/minute")
async def fund_loan_application(
    request: Request,
    loan_application_id: str,
    current_user: BankOfficerDep,
    service: FundingServiceDep,
    data: FundingBody | None = None,
):
    application = await service.fund(
        current_user, loan_application_id, data.reference if data else None
    )
    return LoanApplicationResponse.from_model(application)


# GET /api/v1/loan-applications/{loan_application_id}/settlement/verification
@router.get(
    "/{loan_application_id}/settlement/verification",
    response_model=SettlementVerificationResponse,
    description=(
        "Checks every on-chain record of the application: the hash in AuditRegistry against the "
        "snapshot stored in Firestore and, for the decision and the payout, against the snapshot "
        "rebuilt from the record as it is now. `status` per record: `verified`, `changed` or "
        "`missing` (not on the chain AL-Core is connected to). Anyone who may see the application."
    ),
)
@limiter.limit("30/minute")
async def verify_loan_application(
    request: Request,
    loan_application_id: str,
    current_user: AnyRoleDep,
    service: SettlementServiceDep,
):
    result = await service.verify(current_user, loan_application_id)
    return SettlementVerificationResponse.model_validate(result.model_dump())
