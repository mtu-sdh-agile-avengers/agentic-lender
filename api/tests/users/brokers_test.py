"""GET /api/v1/users/brokers: the brokers an underwriter works with."""

from tests import fakes
from tests.users.bank_officers_test import client

URL = "/api/v1/users/brokers"


def test_officer_gets_only_brokers_with_their_contacts():
    with client(fakes.OFFICER) as c:
        response = c.get(URL)

    assert response.status_code == 200
    assert response.json() == [
        {
            "uid": fakes.BROKER,
            "fullName": "Brian Broker",
            "email": f"{fakes.BROKER}@demo.agenticlender.ie",
            "phone": "+353870000000",
        }
    ]


def test_only_bank_officers_list_brokers():
    for uid in (fakes.BORROWER, fakes.BROKER):
        with client(uid) as c:
            assert c.get(URL).status_code == 403
