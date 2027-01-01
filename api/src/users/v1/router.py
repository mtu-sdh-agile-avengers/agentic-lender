from fastapi import APIRouter, Request, status

from src.auth.dependencies import BankOfficerDep, BrokerDep, CurrentUserDep
from src.rate_limiting import limiter
from src.users.dependencies import UserServiceDep
from src.users.v1.schemas import (
    BankOfficerResponse,
    BrokerResponse,
    UserCreateBody,
    UserResponse,
)

router = APIRouter(prefix="/api/v1/users", tags=["users"])


# POST /api/v1/users/me
@router.post(
    "/me",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    description="Creates user profile record in database.",
    responses={409: {"detail": "User profile already exists"}},
)
@limiter.limit("5/second")
async def create_me(
    request: Request,
    current_user: CurrentUserDep,
    service: UserServiceDep,
    data: UserCreateBody | None = None,
):
    if data is None:
        data = UserCreateBody()

    profile = await service.create_profile(
        current_user, full_name=data.full_name, phone=data.phone
    )

    return UserResponse.parse_from_user(current_user, profile)


# GET /api/v1/users/me
@router.get(
    "/me",
    response_model=UserResponse,
    status_code=status.HTTP_200_OK,
    description="Returns user profile record if it exists.",
    responses={404: {"detail": "User profile not found."}},
)
@limiter.limit("5/minute")
async def get_me(
    request: Request, current_user: CurrentUserDep, service: UserServiceDep
):
    profile = await service.get_profile(current_user)
    return UserResponse.parse_from_user(current_user, profile)


# GET /api/v1/users/bank-officers
@router.get(
    "/bank-officers",
    response_model=list[BankOfficerResponse],
    status_code=status.HTTP_200_OK,
    description=(
        "Returns underwriting bank officers (uid, full name, email) sorted by name, so a broker can pick one "
        "for `PUT /api/v1/loan-applications/{id}/bank-officer`. Brokers only."
    ),
    responses={403: {"description": "Caller is not a broker"}},
)
@limiter.limit("30/minute")
async def get_bank_officers(
    request: Request, current_user: BrokerDep, service: UserServiceDep
):
    officers = await service.get_bank_officers()
    return [BankOfficerResponse.from_model(officer) for officer in officers]


# GET /api/v1/users/brokers
@router.get(
    "/brokers",
    response_model=list[BrokerResponse],
    status_code=status.HTTP_200_OK,
    description=(
        "Returns mortgage brokers (uid, full name, email, phone) sorted by name, so an underwriter can see who "
        "sent an application and contact them. Underwriting bank officers only."
    ),
    responses={403: {"description": "Caller is not a bank officer"}},
)
@limiter.limit("30/minute")
async def get_brokers(
    request: Request, current_user: BankOfficerDep, service: UserServiceDep
):
    brokers = await service.get_brokers()
    return [BrokerResponse.from_model(broker) for broker in brokers]
