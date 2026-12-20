from enum import StrEnum


class ConversationKind(StrEnum):
    BORROWER = "borrower"  # the borrower and their broker or bank officer (started from AL Mobile)
    STAFF = "staff"  # the application's broker and bank officer; the borrower is not a participant
