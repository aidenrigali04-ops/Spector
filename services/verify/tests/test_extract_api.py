from fastapi.testclient import TestClient

from specter_verify.app import app
from specter_verify.extract import extract_citations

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
    monkeypatch.setenv("SPECTER_VERIFY_KEY", "s3cret")
    client = TestClient(app)
    assert client.post("/v1/extract", json={"text": BRIEF}).status_code == 401
    ok = client.post(
        "/v1/extract",
        json={"text": BRIEF},
        headers={"x-specter-internal-key": "s3cret"},
    )
    assert ok.status_code == 200


def test_production_refuses_to_run_without_a_key(monkeypatch):
    monkeypatch.delenv("SPECTER_VERIFY_KEY", raising=False)
    monkeypatch.setenv("SPECTER_ENV", "production")
    client = TestClient(app)
    assert client.post("/v1/extract", json={"text": BRIEF}).status_code == 503


def test_health_is_open():
    assert TestClient(app).get("/health").json() == {"status": "ok"}


def test_resolves_id_and_short_cites():
    text = (
        "Brown v. Board of Education, 347 U.S. 483, 495 (1954). "
        "Id. at 495. "
        "Brown, 347 U.S. at 494."
    )
    cites = extract_citations(text)
    assert [c.type for c in cites] == ["case", "id", "short_case"]
    assert [c.id for c in cites] == ["c0", "c1", "c2"]
    assert cites[0].resolves_to is None
    assert cites[1].resolves_to == cites[0].id
    assert cites[2].resolves_to == cites[0].id


def test_unresolvable_short_cite_stays_none():
    cites = extract_citations("Id. at 12.")
    assert [c.type for c in cites] == ["id"]
    assert cites[0].resolves_to is None


def test_short_cites_resolve_to_the_right_full_cite():
    text = (
        "Brown v. Board of Education, 347 U.S. 483 (1954). "
        "Plessy v. Ferguson, 163 U.S. 537 (1896). "
        "Brown, 347 U.S. at 494."
    )
    cites = extract_citations(text)
    assert cites[2].type == "short_case"
    assert cites[2].resolves_to == cites[0].id


def test_extract_endpoint_returns_ids():
    r = TestClient(app).post("/v1/extract", json={"text": BRIEF})
    ids = [c["id"] for c in r.json()["citations"]]
    assert ids == ["c0", "c1", "c2", "c3"]
    assert r.json()["citations"][2]["resolves_to"] == "c1"
