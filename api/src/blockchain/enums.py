"""Python mirrors of the Solidity enums.

On-chain an enum is just its index (uint8), so the ORDER here must match the contracts exactly.
If a value is ever added to a Solidity enum, it is appended at the end there and here.
"""

from enum import IntEnum


class AuditEventType(IntEnum):
    """`AuditRegistry.EventType`."""

    APPROVED = 0
    CONDITIONALLY_APPROVED = 1
    DECLINED = 2
    FUNDED = 3
    CANCELLED = 4
    CLOSED = 5


class LoanNoteStatus(IntEnum):
    """`LoanNote.Status`."""

    APPROVED = 0
    FUNDED = 1
    CLOSED = 2
    CANCELLED = 3


class CloseReason(IntEnum):
    """`LoanNote.CloseReason`."""

    REPAID = 0
    REFINANCED = 1
