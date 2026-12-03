from fastapi import APIRouter, Request

from src.auth.dependencies import AnyRoleDep, BankOfficerDep
from src.blockchain.dependencies import SettlementServiceDep
from src.blockchain.v1.schemas import AuditVerificationResponse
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


# GET /api/v1/loan-applications/{loan_application_id}/settlement/verification
@router.get(
    "/{loan_application_id}/settlement/verification",
    response_model=list[AuditVerificationResponse],
    description="Re-hashes every stored decision snapshot and checks it against the blockchain.",
)
@limiter.limit("30/minute")
async def verify_loan_application(
    request: Request,
    loan_application_id: str,
    current_user: AnyRoleDep,
    service: SettlementServiceDep,
):
    results = await service.verify(current_user, loan_application_id)
    return [AuditVerificationResponse.model_validate(r.model_dump()) for r in results]
