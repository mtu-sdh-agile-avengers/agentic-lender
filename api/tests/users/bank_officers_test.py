"""GET /api/v1/users/bank-officers: list of underwriters a broker can assign."""

from src.auth.enums import UserRole
from src.auth.models import AuthUserModel
from src.users.dependencies import get_user_service
from src.users.models import UserProfileModel
from src.users.service import UserService
from tests import fakes

URL = "/api/v1/users/bank-officers"


class FakeUserProfiles:
    """`UserProfileRepositoryPort` over a list."""

    def __init__(self, profiles: list[UserProfileModel]) -> None:
        self.profiles = profiles

    async def add_user_profile(self, user_model: UserProfileModel) -> None:
        self.profiles.append(user_model)

    async def get_user_profile(self, uid: str) -> UserProfileModel | None:
        return next((p for p in self.profiles if p.uid == uid), None)

    async def get_user_profiles(self, uids: list[str]) -> dict[str, UserProfileModel]:
        return {p.uid: p for p in self.profiles if p.uid in uids}

    async def get_user_profiles_by_role(
        self, role: UserRole, limit: int = 100
    ) -> list[UserProfileModel]:
        return [p for p in self.profiles if p.role == role][:limit]


class UnusedAuth:
    """`AuthGatewayPort` that must not be called: listing officers never touches Firebase Auth."""

    async def set_user_role(self, uid: str, role: UserRole) -> None:
        raise AssertionError("not expected")

    async def get_user_account(self, uid: str) -> AuthUserModel:
        raise AssertionError("not expected")

    async def add_user_account(self, user: AuthUserModel) -> None:
        raise AssertionError("not expected")


def profile(uid: str, role: UserRole, full_name: str | None) -> UserProfileModel:
    return UserProfileModel(
        uid=uid,
        email=f"{uid}@demo.agenticlender.ie",
        full_name=full_name,
        role=role,
        phone="+353870000000",
    )


PROFILES = [
    profile("uid-officer-z", UserRole.BANK_OFFICER, "Zoe Officer"),
    profile("uid-officer-a", UserRole.BANK_OFFICER, "aoife Officer"),
    profile("uid-officer-noname", UserRole.BANK_OFFICER, None),
    profile(fakes.BROKER, UserRole.BROKER, "Brian Broker"),
    profile(fakes.BORROWER, UserRole.BORROWER, "Bríd Borrower"),
]


def client(uid: str = fakes.BROKER, profiles: list[UserProfileModel] = PROFILES):
    service = UserService(FakeUserProfiles(list(profiles)), auth=UnusedAuth())
    return fakes.client_as(uid, {get_user_service: lambda: service})


def test_broker_gets_only_bank_officers_sorted_by_name():
    with client() as c:
        response = c.get(URL)

    assert response.status_code == 200
    body = response.json()
    assert [o["uid"] for o in body] == [
        "uid-officer-a",
        "uid-officer-z",
        "uid-officer-noname",
    ]
    assert body[0] == {
        "uid": "uid-officer-a",
        "fullName": "aoife Officer",
        "email": "uid-officer-a@demo.agenticlender.ie",
    }


def test_no_bank_officers_means_empty_list():
    with client(profiles=[profile(fakes.BROKER, UserRole.BROKER, "Brian Broker")]) as c:
        response = c.get(URL)

    assert response.status_code == 200
    assert response.json() == []


def test_only_brokers_list_bank_officers():
    for uid in (fakes.BORROWER, fakes.OFFICER):
        with client(uid) as c:
            assert c.get(URL).status_code == 403