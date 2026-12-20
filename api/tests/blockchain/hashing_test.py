import datetime
import hashlib

import pytest

from src.blockchain.hashing import (
    application_ref,
    canonical_json,
    doc_hash,
    euro_to_cents,
    from_hex,
    percent_to_bps,
    person_ref,
    to_hex,
)


def test_keccak_matches_ethereum():
    # keccak256("abc"): a published test vector, also what ethers.id("abc") returns.
    # (Python's hashlib.sha3_256 is NOT keccak256: the padding differs.)
    assert to_hex(application_ref("abc")) == (
        "0x4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45"
    )


def test_person_ref_depends_on_salt_and_requires_it():
    assert person_ref("uid-1", "salt-a") != person_ref("uid-1", "salt-b")
    assert person_ref("uid-1", "salt-a") == person_ref("uid-1", "salt-a")
    with pytest.raises(ValueError):
        person_ref("uid-1", "")


def test_canonical_json_ignores_key_order_and_whitespace():
    a = {"b": 1, "a": {"y": 2, "x": "é"}}
    b = {"a": {"x": "é", "y": 2}, "b": 1}
    assert canonical_json(a) == canonical_json(b) == '{"a":{"x":"é","y":2},"b":1}'
    assert doc_hash(a) == doc_hash(b)


def test_doc_hash_is_plain_sha256_of_the_canonical_text():
    snapshot = {"decision": "Approved", "loan_amount": 30000000}
    expected = hashlib.sha256(canonical_json(snapshot).encode("utf-8")).digest()
    assert doc_hash(snapshot) == expected


def test_one_changed_digit_changes_the_hash():
    assert doc_hash({"loan_amount": 30000000}) != doc_hash({"loan_amount": 30000001})


def test_datetimes_must_be_timezone_aware():
    aware = datetime.datetime(2026, 11, 24, 12, 0, tzinfo=datetime.UTC)
    assert canonical_json({"at": aware}) == '{"at":"2026-11-24T12:00:00+00:00"}'
    with pytest.raises(ValueError):
        canonical_json({"at": datetime.datetime(2026, 11, 24, 12, 0)})


def test_nan_is_rejected():
    with pytest.raises(ValueError):
        canonical_json({"x": float("nan")})


@pytest.mark.parametrize(
    ("euro", "cents"),
    [
        (300000, 30_000_000),
        (300000.0, 30_000_000),
        ("0.1", 10),
        (0.1, 10),
        (1.005, 101),
    ],
)
def test_euro_to_cents(euro, cents):
    assert euro_to_cents(euro) == cents


def test_percent_to_bps():
    assert percent_to_bps(4.25) == 425
    assert percent_to_bps("3.5") == 350


def test_hex_round_trip():
    raw = bytes(range(32))
    assert from_hex(to_hex(raw)) == raw
