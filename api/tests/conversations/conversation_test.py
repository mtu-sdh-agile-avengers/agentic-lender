"""ALG4-105: the broker and the bank officer of an application message each other (staff conversation)."""

import asyncio
import datetime

import pytest

from src.auth.enums import UserRole
from src.conversations.dependencies import get_conversation_service
from src.conversations.enums import ConversationKind
from src.conversations.exceptions import (
    ConversationNotFoundError,
    StaffConversationUnavailableError,
)
from src.conversations.models import ConversationModel, MessageModel
from src.conversations.service import ConversationService
from src.loan_applications.exceptions import (
    LoanApplicationAccessError,
    LoanApplicationNotFoundError,
)
from src.loan_applications.models import LoanApplicationModel
from src.users.models import UserProfileModel
from tests import fakes

URL = "/api/v1/conversations"
STAFF_ID = f"app-1_staff_{fakes.BROKER}_{fakes.OFFICER}"


class FakeConversations:
    """`ConversationRepositoryPort` over dicts."""

    def __init__(self) -> None:
        self.conversations: dict[str, ConversationModel] = {}
        self.messages: dict[str, list[MessageModel]] = {}

    async def create_conversation(
        self, conversation: ConversationModel
    ) -> ConversationModel:
        return self.conversations.setdefault(conversation.id, conversation)

    async def get_conversation(self, conversation_id: str) -> ConversationModel | None:
        return self.conversations.get(conversation_id)

    async def get_conversations(
        self, participant_id: str, limit: int = 100
    ) -> list[ConversationModel]:
        mine = [
            c
            for c in self.conversations.values()
            if participant_id in c.participant_ids
        ]
        return sorted(mine, key=lambda c: c.last_message_at, reverse=True)[:limit]

    async def add_message(
        self, conversation: ConversationModel, message: MessageModel
    ) -> MessageModel:
        thread = self.messages.setdefault(conversation.id, [])
        saved = message.model_copy(update={"id": f"msg-{len(thread) + 1}"})
        thread.append(saved)
        stored = self.conversations[conversation.id]
        stored.last_message_preview = saved.text
        stored.last_sender_id = saved.sender_id
        stored.last_message_at = saved.created_at
        stored.unread_by = [
            uid for uid in stored.participant_ids if uid != saved.sender_id
        ]
        return saved

    async def get_messages(
        self,
        conversation_id: str,
        limit: int = 100,
        before: datetime.datetime | None = None,
    ) -> list[MessageModel]:
        return self.messages.get(conversation_id, [])[-limit:]

    async def mark_read(self, conversation_id: str, participant_id: str) -> None:
        stored = self.conversations[conversation_id]
        stored.unread_by = [uid for uid in stored.unread_by if uid != participant_id]


class FakeProfiles:
    """`UserProfileRepositoryPort.get_user_profiles` for the four people in these tests."""

    profiles = {
        uid: UserProfileModel(
            uid=uid, email=f"{uid}@demo.agenticlender.ie", full_name=name, role=role
        )
        for uid, name, role in (
            (fakes.BORROWER, "Bríd Borrower", UserRole.BORROWER),
            (fakes.BROKER, "Brian Broker", UserRole.BROKER),
            (fakes.OFFICER, "Orla Officer", UserRole.BANK_OFFICER),
            (fakes.OTHER_OFFICER, "Oisín Officer", UserRole.BANK_OFFICER),
        )
    }

    async def get_user_profiles(self, uids: list[str]) -> dict[str, UserProfileModel]:
        return {uid: self.profiles[uid] for uid in uids if uid in self.profiles}


def application(
    *, broker: str | None = fakes.BROKER, officer: str | None = fakes.OFFICER
) -> LoanApplicationModel:
    app = fakes.application(assessed=False)
    app.broker_id, app.bank_officer_id = broker, officer
    return app


def make_service(
    app: LoanApplicationModel | None = None,
) -> tuple[ConversationService, FakeConversations]:
    conversations = FakeConversations()
    applications = fakes.FakeApplications(app or application())
    return ConversationService(conversations, applications, FakeProfiles()), conversations


def open_as(
    service: ConversationService,
    uid: str,
    *,
    with_officer: bool = False,
    app_id: str = "app-1",
) -> ConversationModel:
    return asyncio.run(
        service.open_conversation(fakes.user(uid), app_id, with_officer=with_officer)
    )


def test_broker_and_officer_share_one_staff_conversation():
    service, _ = make_service()
    by_broker = open_as(service, fakes.BROKER, with_officer=True)
    by_officer = open_as(service, fakes.OFFICER)  # with_officer is ignored for staff
    assert by_broker.id == by_officer.id == STAFF_ID
    assert by_broker.kind is ConversationKind.STAFF
    assert by_broker.participant_ids == [fakes.BROKER, fakes.OFFICER]
    assert by_broker.borrower_id is None


def test_borrower_is_not_part_of_the_staff_conversation():
    service, _ = make_service()
    conversation = open_as(service, fakes.BROKER)
    asyncio.run(
        service.send_message(
            fakes.user(fakes.BROKER), conversation.id, "Payslips look fine"
        )
    )

    borrower = fakes.user(fakes.BORROWER)
    assert asyncio.run(service.inbox(borrower)) == []
    with pytest.raises(ConversationNotFoundError):
        asyncio.run(service.read_messages(borrower, conversation.id))
    with pytest.raises(ConversationNotFoundError):
        asyncio.run(service.send_message(borrower, conversation.id, "Hello?"))


def test_message_stays_unread_for_the_other_side_until_read():
    service, _ = make_service()
    conversation = open_as(service, fakes.BROKER)
    asyncio.run(
        service.send_message(
            fakes.user(fakes.BROKER),
            conversation.id,
            "  Can you look at this one today?  ",
        )
    )
    officer = fakes.user(fakes.OFFICER)

    [entry] = asyncio.run(service.inbox(officer))
    assert entry.unread
    assert entry.other_participant.full_name == "Brian Broker"

    messages = asyncio.run(service.read_messages(officer, conversation.id))
    assert [m.text for m in messages] == ["Can you look at this one today?"]
    assert messages[0].sender_role is UserRole.BROKER
    [entry] = asyncio.run(service.inbox(officer))
    assert not entry.unread


def test_broker_cannot_open_it_before_an_officer_is_assigned():
    service, conversations = make_service(application(officer=None))
    with pytest.raises(StaffConversationUnavailableError):
        open_as(service, fakes.BROKER)
    assert conversations.conversations == {}


def test_only_the_assigned_broker_and_officer_can_open_it():
    # brokers can see unclaimed applications, but are not assigned to them
    service, _ = make_service(application(broker=None, officer=None))
    with pytest.raises(LoanApplicationAccessError):
        open_as(service, fakes.BROKER)

    # another bank officer cannot see the application at all
    service, _ = make_service()
    with pytest.raises(LoanApplicationNotFoundError):
        open_as(service, fakes.OTHER_OFFICER)
    with pytest.raises(LoanApplicationNotFoundError):
        open_as(service, fakes.BROKER, app_id="missing")


def test_a_new_officer_gets_a_new_conversation():
    app = application()
    service, _ = make_service(app)
    first = open_as(service, fakes.OFFICER)

    app.bank_officer_id = fakes.OTHER_OFFICER  # e.g. the first officer handed it back
    second = open_as(service, fakes.OTHER_OFFICER)

    assert second.id != first.id
    assert second.participant_ids == [fakes.BROKER, fakes.OTHER_OFFICER]
    with pytest.raises(ConversationNotFoundError):
        asyncio.run(service.read_messages(fakes.user(fakes.OTHER_OFFICER), first.id))


def test_borrower_conversations_are_unchanged():
    service, _ = make_service()
    conversation = open_as(service, fakes.BORROWER, with_officer=True)
    assert conversation.id == "app-1_officer"
    assert conversation.kind is ConversationKind.BORROWER
    assert conversation.participant_ids == [fakes.BORROWER, fakes.OFFICER]


def client(uid: str, service: ConversationService):
    return fakes.client_as(uid, {get_conversation_service: lambda: service})


def test_route_opens_the_staff_conversation_for_both_sides():
    service, _ = make_service()
    with client(fakes.BROKER, service) as c:
        response = c.post(URL, json={"loanApplicationId": "app-1", "withOfficer": True})
    assert response.status_code == 201
    assert response.json()["id"] == STAFF_ID
    assert response.json()["kind"] == "staff"

    with client(fakes.OFFICER, service) as c:
        assert c.post(URL, json={"loanApplicationId": "app-1"}).json()["id"] == STAFF_ID
        inbox = c.get(URL).json()
    assert [(row["kind"], row["interlocutor"]["role"]) for row in inbox] == [
        ("staff", "mortgage_broker")
    ]


def test_route_answers_409_until_an_officer_is_assigned():
    service, _ = make_service(application(officer=None))
    with client(fakes.BROKER, service) as c:
        response = c.post(URL, json={"loanApplicationId": "app-1"})
    assert response.status_code == 409


def test_route_still_gives_borrowers_their_own_conversation():
    service, _ = make_service()
    with client(fakes.BORROWER, service) as c:
        response = c.post(URL, json={"loanApplicationId": "app-1"})
    assert response.status_code == 201
    assert response.json()["kind"] == "borrower"
    assert response.json()["id"] == "app-1_broker"
