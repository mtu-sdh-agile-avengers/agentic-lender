from typing import Protocol

from src.auth.enums import UserRole
from src.users.models import UserProfileModel


class UserProfileRepositoryPort(Protocol):
    async def add_user_profile(self, user_model: UserProfileModel) -> None: ...
    async def get_user_profile(self, uid: str) -> UserProfileModel | None: ...
    async def get_user_profiles(
        self, uids: list[str]
    ) -> dict[str, UserProfileModel]: ...
    async def get_user_profiles_by_role(
        self, role: UserRole, limit: int = 100
    ) -> list[UserProfileModel]: ...