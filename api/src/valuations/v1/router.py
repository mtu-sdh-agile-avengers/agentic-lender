from fastapi import APIRouter, Request, status

from src.ai_engine_client.dependencies import AIEngineClientDep
from src.auth.dependencies import AnyRoleDep
from src.rate_limiting import limiter
from src.valuations.v1.schemas import ValuationCreateBody, ValuationResponse

router = APIRouter(
    prefix="/api/v1/valuations",
    tags=["valuations"],
)


# POST /api/v1/valuations
@router.post(
    "",
    status_code=status.HTTP_200_OK,
    response_model=ValuationResponse,
    description=(
        "Estimates the market asking value of a property with the AI valuation model (AL-AI Engine). "
        "With `askingPrice`, also says how far the price is from the estimate. Nothing is saved. "
        "Not a valuation for lending purposes. 503 if the AI engine or its model is unavailable."
    ),
)
@limiter.limit("20/minute")
async def create_valuation(
    request: Request,
    data: ValuationCreateBody,
    current_user: AnyRoleDep,
    ai_engine: AIEngineClientDep,
):
    body = await ai_engine.create_valuation(data.to_engine_input())
    return ValuationResponse.model_validate(body)
