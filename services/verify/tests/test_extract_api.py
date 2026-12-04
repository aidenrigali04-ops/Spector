from fastapi.testclient import TestClient

from spector_verify.app import app
from spector_verify.extract import extract_citations

BRIEF = (
    "See Varghese v. China Southern Airlines Co., 925 F.3d 1339, 1345 (11th Cir. 2019); "
    "Palsgraf v. Long Island R.R. Co., 248 N.Y. 339, 344 (1928). Id. at 345. See also 28 U.S.C. § 1331."
)


def test_extracts_case_short_and_statute_citations():
    cites = extract_citations(BRIEF)
    types = [c.type for c in cites]
    assert types == ["case", "case", "id", "law"]

    varghese = cites[0]
    assert (varghese.volume, varghese.reporter, varghese.page) == (
        "925",
        "F.3d",
        "1339",
    )
    assert varghese.pin_cite == "1345"
    assert varghese.year == "2019"
    assert varghese.plaintiff == "Varghese"
    assert BRIEF[varghese.span.start : varghese.span.end] == "925 F.3d 1339"
    assert varghese.full_text.startswith("Varghese v. China Southern Airlines Co.")


def test_extract_endpoint():
    client = TestClient(app)
    r = client.post("/v1/extract", json={"text": BRIEF})
    assert r.status_code == 200
    assert len(r.json()["citations"]) == 4


def test_internal_key_is_enforced_when_configured(monkeypatch):
    monkeypatch.setenv("SPECTOR_VERIFY_KEY", "s3cret")
    client = TestClient(app)
    assert client.post("/v1/extract", json={"text": BRIEF}).status_code == 401
    ok = client.post(
        "/v1/extract",
        json={"text": BRIEF},
        headers={"x-spector-internal-key": "s3cret"},
    )
    assert ok.status_code == 200


def test_production_refuses_to_run_without_a_key(monkeypatch):
    monkeypatch.delenv("SPECTOR_VERIFY_KEY", raising=False)
    monkeypatch.setenv("SPECTOR_ENV", "production")
    client = TestClient(app)
    assert client.post("/v1/extract", json={"text": BRIEF}).status_code == 503


def test_health_is_open():
    assert TestClient(app).get("/health").json() == {"status": "ok"}
