from spector_verify.quotes import match_quote

PALSGRAF = (
    "The risk reasonably to be perceived defines the duty to be obeyed, and risk imports relation; "
    "it is risk to another or to others within the range of apprehension. "
    "Proof of negligence in the air, so to speak, will not do."
)


def test_exact_quote():
    r = match_quote(
        "The risk reasonably to be perceived defines the duty to be obeyed", PALSGRAF
    )
    assert r.status == "exact"
    assert r.similarity == 1.0


def test_typography_is_not_a_difference():
    r = match_quote(
        "“Proof of negligence in the air,  so to speak, will not do.”", PALSGRAF
    )
    assert r.status == "exact"


def test_first_letter_case_change_plain_and_bracketed():
    assert (
        match_quote("the risk reasonably to be perceived", PALSGRAF).status == "exact"
    )
    assert (
        match_quote("[t]he risk reasonably to be perceived", PALSGRAF).status
        == "exact_with_alterations"
    )


def test_ellipsis_omission_in_order():
    r = match_quote(
        "The risk reasonably to be perceived defines the duty . . . within the range of apprehension",
        PALSGRAF,
    )
    assert r.status == "exact_with_alterations"


def test_ellipsis_out_of_order_is_not_a_match():
    r = match_quote(
        "within the range of apprehension ... The risk reasonably to be perceived",
        PALSGRAF,
    )
    assert r.status in {"mismatch", "not_found"}


def test_bracketed_substitution():
    r = match_quote("[Negligence] in the air, so to speak, will not do", PALSGRAF)
    assert r.status == "exact_with_alterations"


def test_changed_word_is_a_misquote_with_a_diff():
    r = match_quote(
        "The risk foreseeably perceived defines the duty to be obeyed", PALSGRAF
    )
    assert r.status == "mismatch"
    assert r.diff is not None
    assert "+foreseeably" in r.diff
    assert "-reasonably" in r.diff


def test_fabricated_quote_is_not_found():
    r = match_quote(
        "Airlines owe passengers the highest degree of care under the Montreal Convention",
        PALSGRAF,
    )
    assert r.status == "not_found"


def test_empty_quote_is_not_found():
    assert match_quote('""', PALSGRAF).status == "not_found"


def _client():
    from fastapi.testclient import TestClient

    from spector_verify.app import app

    return TestClient(app)


TWO_PAGES = [
    {"page": 494, "text": "Some earlier text about schools. Education is perhaps the"},
    {
        "page": 495,
        "text": "most important function of state and local governments. We conclude that "
        "separate is inherently unequal.",
    },
]


def test_quote_match_returns_page():
    from spector_verify.quotes import Page, match_quote_in_pages

    r = match_quote_in_pages(
        "We conclude that separate is inherently unequal.",
        [Page(**p) for p in TWO_PAGES],
    )
    assert r.status == "exact"
    assert (r.page, r.end_page) == (495, 495)


def test_quote_spanning_pages_reports_both():
    from spector_verify.quotes import Page, match_quote_in_pages

    r = match_quote_in_pages(
        "Education is perhaps the most important function of state",
        [Page(**p) for p in TWO_PAGES],
    )
    assert r.status == "exact"
    assert (r.page, r.end_page) == (494, 495)


def test_pages_endpoint_matches_with_pages():
    r = _client().post(
        "/v1/quotes/match",
        json={
            "quote": "We conclude that separate is inherently unequal.",
            "pages": TWO_PAGES,
        },
    )
    assert r.status_code == 200
    assert r.json()["status"] == "exact"
    assert r.json()["page"] == 495
    assert r.json()["end_page"] == 495


def test_source_text_still_accepted_and_has_no_page():
    r = _client().post(
        "/v1/quotes/match",
        json={
            "quote": "inherently unequal",
            "source_text": "separate is inherently unequal.",
        },
    )
    assert r.status_code == 200
    assert r.json()["status"] == "exact"
    assert r.json()["page"] is None
    assert r.json()["end_page"] is None


def test_exactly_one_of_source_text_or_pages_is_required():
    c = _client()
    neither = c.post("/v1/quotes/match", json={"quote": "x"})
    both = c.post(
        "/v1/quotes/match",
        json={"quote": "x", "source_text": "x", "pages": TWO_PAGES},
    )
    assert neither.status_code == 422
    assert both.status_code == 422


def test_mismatch_on_pages_reports_page_of_closest_passage():
    from spector_verify.quotes import Page, match_quote_in_pages

    r = match_quote_in_pages(
        "We conclude that separate is inherently equal.",
        [Page(**p) for p in TWO_PAGES],
    )
    assert r.status == "mismatch"
    assert r.page == 495


def test_not_found_has_no_page():
    from spector_verify.quotes import Page, match_quote_in_pages

    r = match_quote_in_pages(
        "Completely unrelated sentence about contracts.",
        [Page(**p) for p in TWO_PAGES],
    )
    assert r.status == "not_found"
    assert r.page is None and r.end_page is None
