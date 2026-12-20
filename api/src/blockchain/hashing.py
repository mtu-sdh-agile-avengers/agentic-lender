"""Hashes and unit conversions that must match what the contracts store.

Two kinds of hashes go on-chain:
    * refs (keccak256): pseudonymous IDs used to FIND data -- applicationRef, borrowerRef, actorRef.
    * document hashes (SHA-256): fingerprints used to CHECK data -- docHash / auditHash.

Neither can be reversed. People (borrowers, officers) are hashed together with a secret salt
(CHAIN_REF_SALT), so nobody outside AL-Core can link a ref to a uid, even knowing the uid.
"""

import datetime
import hashlib
import json
from collections.abc import Mapping
from decimal import ROUND_HALF_UP, Decimal
from enum import Enum
from typing import Any

from eth_utils import keccak

# --------------------------------------------------------------------------- refs


def application_ref(application_id: str) -> bytes:
    """keccak256 of the Firestore loan application ID (no salt: the ID is random, not personal).

    Same value as `ethers.id(application_id)` in the contract tests.
    """
    if not application_id:
        raise ValueError("application_id is required")
    return keccak(text=application_id)


def person_ref(uid: str, salt: str) -> bytes:
    """keccak256 of `salt:uid` for a borrower or an officer.

    Raises:
        ValueError: if uid or salt is empty; an unsalted person ref could be linked to the uid.
    """
    if not uid:
        raise ValueError("uid is required")
    if not salt:
        raise ValueError("salt is required (CHAIN_REF_SALT)")
    return keccak(text=f"{salt}:{uid}")


# ---------------------------------------------------------------- document hashes


def _json_default(value: Any) -> Any:
    """Serializes the few non-JSON types a snapshot may contain, always the same way."""
    if isinstance(value, datetime.datetime):
        if value.tzinfo is None:
            raise ValueError(
                "naive datetime in snapshot; use timezone-aware UTC datetimes"
            )
        return value.astimezone(datetime.UTC).isoformat()
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, Decimal):
        return str(value)
    raise TypeError(f"{type(value).__name__} is not allowed in a snapshot")


def canonical_json(snapshot: Mapping[str, Any]) -> str:
    """The exact text that is hashed: sorted keys, no whitespace, UTF-8, no NaN/Infinity.

    {"b": 1, "a": 2} and {"a": 2, "b": 1} give the same text and therefore the same hash.
    Store this text (e.g. in the audit pack): verification re-hashes it byte for byte.
    """
    return json.dumps(
        snapshot,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
        default=_json_default,
    )


def sha256_text(text: str) -> bytes:
    """SHA-256 of a UTF-8 string; 32 bytes, the on-chain `bytes32`."""
    return hashlib.sha256(text.encode("utf-8")).digest()


def doc_hash(snapshot: Mapping[str, Any]) -> bytes:
    """SHA-256 of the canonical JSON of a snapshot."""
    return sha256_text(canonical_json(snapshot))


# ------------------------------------------------------------------- conversions


def to_hex(value: bytes) -> str:
    """bytes -> '0x...' (lowercase), the format used in Firestore and on block explorers."""
    return "0x" + bytes(value).hex()


def from_hex(value: str) -> bytes:
    """'0x...' -> bytes."""
    return bytes.fromhex(value.removeprefix("0x"))


def euro_to_cents(amount: float | str | Decimal) -> int:
    """Euro amount -> integer cents, rounded half-up (Solidity has no fractions).

    Goes through str() so that a float like 0.1 is not turned into 0.1000000000000000055.
    """
    cents = (Decimal(str(amount)) * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP)
    if cents < 0:
        raise ValueError("amount must not be negative")
    return int(cents)


def percent_to_bps(rate_percent: float | str | Decimal) -> int:
    """Interest rate in percent -> basis points: 4.25 -> 425."""
    bps = (Decimal(str(rate_percent)) * 100).quantize(
        Decimal(1), rounding=ROUND_HALF_UP
    )
    if bps < 0:
        raise ValueError("rate must not be negative")
    return int(bps)
