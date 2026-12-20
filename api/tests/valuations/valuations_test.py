"""ALG4-77: POST /api/v1/valuations (Fair-Price Checker in AL-Mobile -> AL-Core -> AL-AI Engine)."""

import httpx
import pytest

from src.ai_engine_client.client import AIEngineClient
from src.ai_engine_client.dependencies import get_ai_engine_client
from tests import fakes

URL = "/api/v1/valuations"

# What AL-Mobile sends (camelCase, like every AL-Core body)
BODY = {
    "county": "Cork",
    "floorAreaM2": 110,
    "bedrooms": 3,
    "bathrooms": 2,
    "propertyType": "Semi-D",
    "ber": "B2",
    "askingPrice": 350000,
}

# What AL-AI Engine answers (snake_case, `ValuationResponse` of ai/app/schemas.py)
ENGINE_ANSWER = {
    "estimate": 320000,
    "range": {"low": 294000, "high": 346000, "basis": "+-8% model error (MAPE)"},
    "currency": "EUR",
    "model_version": "avm-2026.11",
    "coordinates_source": "county_centroid",
    "ber_known": True,
    "comparison": {"asking_price": 350000, "gap_percent": 9.4, "overvalued": False},
    "disclaimer": "Estimated market asking value from listing data. Not a valuation for lending purposes.",
}


def client(engine_status: int = 200, uid: str = fakes.BORROWER):
    """TestClient as `uid`; the AI engine is an httpx.MockTransport that records what it received."""
    received: list[httpx.Request] = []

    def engine(request: httpx.Request) -> httpx.Response:
        received.append(request)
        if engine_status == 200:
            return httpx.Response(200, json=ENGINE_ANSWER)
        return httpx.Response(
            engine_status, json={"detail": "valuation model is not loaded"}
        )

    ai = AIEngineClient("http://ai:8001", "key", transport=httpx.MockTransport(engine))
    return fakes.client_as(uid, {get_ai_engine_client: lambda: ai}), received


@pytest.mark.parametrize("uid", [fakes.BORROWER, fakes.BROKER, fakes.OFFICER])
def test_estimate_is_returned_in_camel_case(uid):
    context, received = client(uid=uid)
    with context as c:
        response = c.post(URL, json=BODY)
    assert response.status_code == 200
    body = response.json()
    assert body["estimate"] == 320000
    assert body["range"] == {
        "low": 294000,
        "high": 346000,
        "basis": "+-8% model error (MAPE)",
    }
    assert body["modelVersion"] == "avm-2026.11"
    assert body["coordinatesSource"] == "county_centroid"
    assert body["comparison"] == {
        "askingPrice": 350000,
        "gapPercent": 9.4,
        "overvalued": False,
    }
    assert len(received) == 1


def test_engine_gets_snake_case_without_nulls():
    context, received = client()
    with context as c:
        c.post(
            URL, json={k: v for k, v in BODY.items() if k not in ("ber", "askingPrice")}
        )
    request = received[0]
    assert request.method == "POST" and request.url.path == "/v1/valuations"
    assert request.headers["X-Internal-Key"] == "key"
    assert httpx.Response(200, content=request.content).json() == {
        "county": "Cork",
        "floor_area_m2": 110.0,
        "bedrooms": 3,
        "bathrooms": 2,
        "property_type": "Semi-D",
    }


@pytest.mark.parametrize(
    "change",
    [
        {"county": "Atlantis"},
        {"propertyType": "Castle"},
        {"floorAreaM2": 5},
        {"bedrooms": 0},
        {"ber": "Z9"},
        {"latitude": 53.3},  # longitude missing
        {"askingPrice": 0},
    ],
)
def test_invalid_input_never_reaches_the_engine(change):
    context, received = client()
    with context as c:
        assert c.post(URL, json=BODY | change).status_code == 422
    assert received == []


def test_engine_without_model_gives_503():
    context, _ = client(engine_status=503)
    with context as c:
        assert c.post(URL, json=BODY).status_code == 503
