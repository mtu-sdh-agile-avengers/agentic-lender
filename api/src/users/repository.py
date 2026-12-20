from typing import Any

from google.cloud.exceptions import Conflict
from google.cloud.firestore_v1 import FieldFilter

from src.auth.enums import UserRole
from src.enums import CollectionPath
from src.firebase.repository import FirestoreRepository
from src.users.exceptions import UserProfileAlreadyExistsError
from src.users.models import UserProfileModel


class UserProfileFirestoreRepository(FirestoreRepository[UserProfileModel]):
    col = CollectionPath.USERS

    def _to_doc(self, entity: UserProfileModel) -> dict[str, Any]:
        return entity.model_dump(exclude={"uid"})

    def _from_doc(self, doc_id: str, data: dict[str, Any]) -> UserProfileModel:
        return UserProfileModel.model_validate({**data, "uid": doc_id})

    async def add_user_profile(self, user_model: UserProfileModel) -> None:
        try:
            await self._add(user_model.uid, user_model)
        except Conflict:
            raise UserProfileAlreadyExistsError(user_model.uid)

    async def get_user_profile(self, uid: str) -> UserProfileModel | None:
        return await self._get(uid)

    async def get_user_profiles(self, uids: list[str]) -> dict[str, UserProfileModel]:
        return await self._get_many(uids)

    async def get_user_profiles_by_role(
        self, role: UserRole, limit: int = 100
    ) -> list[UserProfileModel]:
        """Returns profiles of users with the given role.

        Args:
            role: user role to look for.
            limit: max amount of profiles read from Firestore.

        Returns:
            list[UserProfileModel]: matching profiles, in no particular order; empty list if none.
        """
        query = self._col_ref.where(filter=FieldFilter("role", "==", role.value))
        return await self._stream(query.limit(limit))