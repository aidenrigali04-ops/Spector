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
