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


def test_a_bracketed_letter_in_the_middle_of_a_quote():
    r = match_quote(
        "so to speak, will not do. [t]he risk",
        "So to speak, will not do. The risk is real.",
    )
    assert r.status == "exact_with_alterations"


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


LETTER = (
    "Our work covers [Engagement.Scope]. It does not cover any other matter. We bill for our time at our "
    "standard hourly rates, currently [Fee.HourlyRate] per hour for aiden. We ask for a retainer of "
    "[Fee.Retainer], held in our trust account and applied to our final invoice."
)


def test_the_sources_own_brackets_are_quoted_exactly():
    # An agreement's unfilled blanks.
    for quote in (
        "Our work covers [Engagement.Scope].",
        "We bill for our time at our standard hourly rates, currently [Fee.HourlyRate] per hour for aiden.",
        "we ask for a retainer of [Fee.Retainer], held in our trust account",
    ):
        r = match_quote(quote, LETTER)
        assert r.status == "exact", quote
        assert r.matched_text is not None
        assert r.matched_text.lower() == quote.lower()
    # An opinion that quotes another with its alterations marked.
    opinion = (
        'The court held that "[t]he duty ... runs to [every] tenant" in the building.'
    )
    assert (
        match_quote("[t]he duty ... runs to [every] tenant", opinion).status == "exact"
    )


def test_an_alteration_beside_the_sources_own_bracket():
    r = match_quote(
        "[The firm asks] for a retainer of [Fee.Retainer], held in [its] trust account",
        LETTER,
    )
    assert r.status == "exact_with_alterations"


def test_a_changed_word_beside_the_sources_own_bracket_is_a_misquote():
    r = match_quote(
        "We bill for our time at our reduced hourly rates, currently [Fee.HourlyRate] per hour",
        LETTER,
    )
    assert r.status == "mismatch"
    assert r.diff is not None
    assert "+reduced" in r.diff
    # The blank filled in with a figure the letter doesn't have.
    assert (
        match_quote(
            "standard hourly rates, currently $400 per hour for aiden", LETTER
        ).status
        != "exact"
    )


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


# --- Task 10b: the nearest passage must line up with the changed word -------------------------------
#
# Real failures from the evals: a quote whose last word was changed matched the window one word to the
# left (a word of the previous sentence in, the changed word out), so the diff was "-objectionable." and
# "+careless" instead of "-whistle" and "+careless".

SENTENCE_BEFORE = (
    "The instruction was not objectionable. The only negligence charged in the declaration in respect to "
    "the personal injuries received by plaintiff, and in regard to which the instruction would have "
    "application, was a failure to ring a bell or sound a whistle. The court agreed."
)


def test_changed_last_word_diff_names_the_changed_word():
    r = match_quote(
        "The only negligence charged in the declaration in respect to the personal injuries received by "
        "plaintiff, and in regard to which the instruction would have application, was a failure to ring "
        "a bell or sound a careless",
        SENTENCE_BEFORE,
    )
    assert r.status == "mismatch"
    assert r.diff == "-whistle.\n+careless"
    assert r.matched_text is not None
    assert r.matched_text.startswith("The only negligence")
    assert r.matched_text.endswith("sound a whistle.")


def test_changed_first_word_diff_names_the_changed_word():
    r = match_quote(
        "Incorrect negligence charged in the declaration in respect to the personal injuries received by "
        "plaintiff, and in regard to which the instruction would have application",
        SENTENCE_BEFORE,
    )
    assert r.status == "mismatch"
    assert r.diff == "-The\n-only\n+Incorrect" or r.diff == "-only\n+Incorrect"
    assert r.matched_text is not None and "only negligence charged" in r.matched_text


def test_changed_middle_word_diff_is_one_replacement():
    r = match_quote(
        "The only negligence charged in the declaration in respect to the personal injuries received by "
        "defendant, and in regard to which the instruction would have application",
        SENTENCE_BEFORE,
    )
    assert r.status == "mismatch"
    assert r.diff == "-plaintiff,\n+defendant,"


def test_matched_passage_does_not_start_or_end_on_words_the_quote_lacks():
    r = match_quote(
        "the instruction would have application, was a failure to ring a bell or sound a whistle",
        SENTENCE_BEFORE,
    )
    assert r.status == "exact"
    # A one-word change inside it is still a mismatch, and the passage is exactly the quote's span.
    r = match_quote(
        "the instruction would have application, was a failure to ring a bell or sound a siren",
        SENTENCE_BEFORE,
    )
    assert r.status == "mismatch"
    assert r.diff == "-whistle.\n+siren"
    assert r.matched_text == (
        "the instruction would have application, was a failure to ring a bell or sound a whistle."
    )


def test_a_real_word_change_is_never_an_exact_match():
    # Zero fake quotes pass: every single-word substitution of the quote is a mismatch with a diff.
    quote = (
        "The only negligence charged in the declaration in respect to the personal injuries received "
        "by plaintiff, and in regard to which the instruction would have application, was a failure "
        "to ring a bell or sound a whistle"
    )
    words = quote.split()
    for i in range(len(words)):
        changed = words[:i] + ["zzyzx"] + words[i + 1 :]
        r = match_quote(" ".join(changed), SENTENCE_BEFORE)
        assert r.status == "mismatch", i
        assert r.diff is not None and "+zzyzx" in r.diff, i
        assert r.matched_text is not None and words[i].rstrip(",.") in r.matched_text, i
