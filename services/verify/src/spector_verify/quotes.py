"""Quote fidelity (PLAN.md §4, check 4).

The product rule is "quote matching is exact". The only differences accepted are the ones legal
citation style uses to mark an alteration openly:
  * ellipses ("...", ". . .", "…") mark omitted text: segments must appear in order;
  * brackets mark altered text: "[t]he" may stand for "The", "[the defendant]" for a few words;
  * whitespace, curly vs straight quotes, and dash variants are typography, not wording.
A source can hold brackets and ellipses of its own: an opinion quoting "[t]he duty", an agreement whose
blank reads "[Fee.HourlyRate]". Quoted as they stand there, they alter nothing.
Every other difference is a misquote, reported with a word-level diff against the closest passage.
"""

from __future__ import annotations

import bisect
import difflib
import re
from typing import Literal

from pydantic import BaseModel

QuoteStatus = Literal["exact", "exact_with_alterations", "mismatch", "not_found"]

# Ellipsis forms: "...", ". . .", "…", optionally with a trailing period ("....").
_ELLIPSIS = re.compile(r"\s*(?:\.\s?\.\s?\.(?:\s?\.)?|…)\s*")
_BRACKET = re.compile(r"\[([^\]]{0,80})\]")
_MAX_OMISSION_CHARS = 5000
_MIN_SIMILARITY_FOR_MISMATCH = 0.6


class QuoteMatch(BaseModel):
    status: QuoteStatus
    similarity: float
    """1.0 for a match; otherwise how close the nearest passage is (0–1)."""
    matched_text: str | None = None
    """The source text the quote corresponds to (match), or the closest passage (mismatch)."""
    start: int | None = None
    end: int | None = None
    """Offsets of matched_text in the normalized source."""
    diff: str | None = None
    """Word diff, quote vs. closest passage: "-word" only in the source, "+word" only in the quote."""
    page: int | None = None
    """Page the match (or closest passage) starts on. Only set when matching against pages."""
    end_page: int | None = None
    """Page it ends on; differs from page when the quote spans a page break."""


def normalize(s: str) -> str:
    s = s.replace("‘", "'").replace("’", "'").replace("“", '"').replace("”", '"')
    s = re.sub(r"[‐-―]", "-", s)
    return re.sub(r"\s+", " ", s).strip()


def _literal(segment: str) -> str:
    """Regex for literal text; any run of whitespace in the quote matches any whitespace."""
    return r"\s+".join(re.escape(w) for w in segment.split())


def _pattern_for(quote: str) -> tuple[re.Pattern[str], bool]:
    """Compile the quote to a regex. Returns (pattern, uses_alterations)."""
    altered = False
    parts: list[str] = []
    segments = [s for s in _ELLIPSIS.split(quote)]
    if len(segments) > 1:
        altered = True
    for i, segment in enumerate(segments):
        if i > 0:
            parts.append(rf".{{0,{_MAX_OMISSION_CHARS}}}?")
        if not segment.strip():
            continue
        pos = 0
        seg_parts: list[str] = []
        for m in _BRACKET.finditer(segment):
            altered = True
            seg_parts.append(_literal(segment[pos : m.start()]))
            inner = m.group(1)
            lead = r"\s*" if segment[: m.start()].endswith(" ") else ""
            trail = r"\s*" if segment[m.end() :].startswith(" ") else ""
            if len(inner) == 1 and inner.isalpha():
                # "[t]he" ↔ "The": case change of one letter.
                either_case = re.escape(inner.lower()) + re.escape(inner.upper())
                stands_for = f"{lead}[{either_case}]{trail}"
            else:
                # "[the defendant]" stands in for up to a few words of original text.
                stands_for = r"[^.;:]{0,80}?"
            # The bracket may be the source's own, beside one the quote added.
            seg_parts.append(f"(?:{lead}{_literal(m.group(0))}{trail}|{stands_for})")
            pos = m.end()
        seg_parts.append(_literal(segment[pos:]))
        joined = "".join(p if p else "" for p in seg_parts)
        parts.append(joined)

    return re.compile(_any_first_case("".join(parts), quote), re.DOTALL), altered


def _any_first_case(pattern: str, quote: str) -> str:
    """Allow the first letter of the quote to differ in case (common when a quote starts mid-sentence)."""
    first = re.match(r"([A-Za-z])", quote)
    if first and pattern.startswith(re.escape(first.group(1))):
        ch = first.group(1)
        return "[" + ch.lower() + ch.upper() + "]" + pattern[len(re.escape(ch)) :]
    return pattern


def match_quote(quote: str, source_text: str) -> QuoteMatch:
    q = normalize(quote).strip('"').strip()
    src = normalize(source_text)
    if not q:
        return QuoteMatch(status="not_found", similarity=0.0)

    # Word for word first, brackets and ellipses included: those are then the source's own.
    altered = False
    m = re.search(_any_first_case(_literal(q), q), src)
    if not m:
        pattern, altered = _pattern_for(q)
        m = pattern.search(src)
    if m:
        return QuoteMatch(
            status="exact_with_alterations" if altered else "exact",
            similarity=1.0,
            matched_text=m.group(0),
            start=m.start(),
            end=m.end(),
        )

    return _closest(q, src)


def _key(word: str) -> str:
    return re.sub(r"[^\w']", "", word.lower())


def _closest(quote: str, src: str) -> QuoteMatch:
    """Find the source window most similar to the quote and diff it word by word."""
    q_words = _ELLIPSIS.sub(" ", _BRACKET.sub(" ", quote)).split()
    src_tokens = [(m.group(0), m.start(), m.end()) for m in re.finditer(r"\S+", src)]
    s_words = [t[0] for t in src_tokens]
    if not q_words or not s_words:
        return QuoteMatch(status="not_found", similarity=0.0)

    # Compare on word keys (lowercase, punctuation stripped) so "obeyed," vs "obeyed" is not a
    # difference in the search; the diff still shows the original words.
    s_keys = [_key(w) for w in s_words]
    q_keys = [_key(w) for w in q_words]

    matcher = difflib.SequenceMatcher(None, s_keys, q_keys, autojunk=False)
    anchor = matcher.find_longest_match(0, len(s_keys), 0, len(q_keys))
    if anchor.size == 0:
        return QuoteMatch(status="not_found", similarity=0.0)

    # Align the window so the anchored words line up, then search nearby bounds for the best fit.
    start = max(0, anchor.a - anchor.b)
    end = min(len(s_keys), start + len(q_keys))
    # Score = share of the quote's words found in the window (so the window covers the whole quote),
    # lightly penalizing windows much longer or shorter than the quote. Windows that score the same are
    # told apart by how many edits it takes to turn one into the quote: a changed word at the edge of the
    # quote is one replacement in the aligned window, but a delete plus an insert in a window shifted a
    # word to one side, and the shifted window must not win the tie.
    best_key: tuple[float, int] = (-1.0, 0)
    best_ratio, best = 0.0, (start, max(start + 1, end))
    for lo in range(max(0, start - 4), min(len(s_keys), start + 4)):
        for hi in range(max(lo + 1, end - 4), min(len(s_keys), end + 4) + 1):
            sm = difflib.SequenceMatcher(None, s_keys[lo:hi], q_keys, autojunk=False)
            matched = sum(b.size for b in sm.get_matching_blocks())
            score = round(
                matched / len(q_keys) - 0.01 * abs((hi - lo) - len(q_keys)), 9
            )
            edits = sum(1 for op in sm.get_opcodes() if op[0] != "equal")
            key = (score, -edits)
            if key > best_key:
                best_key, best_ratio, best = key, sm.ratio(), (lo, hi)

    lo, hi = best
    if best_ratio < _MIN_SIMILARITY_FOR_MISMATCH:
        return QuoteMatch(status="not_found", similarity=round(best_ratio, 3))

    def opcodes() -> list[tuple[str, int, int, int, int]]:
        return difflib.SequenceMatcher(
            None, s_keys[lo:hi], q_keys, autojunk=False
        ).get_opcodes()

    # The passage starts and ends where the quote does: source words beyond the quote's first and last
    # words (a word of the neighbouring sentence the window reached for) were not quoted.
    ops = opcodes()
    if len(ops) > 1 and ops[0][0] == "delete":
        lo += ops[0][2]
        ops = opcodes()
    if len(ops) > 1 and ops[-1][0] == "delete":
        hi = lo + ops[-1][1]
        ops = opcodes()
    diff_lines: list[str] = []
    for tag, i1, i2, j1, j2 in ops:
        if tag in ("replace", "delete"):
            diff_lines += [f"-{w}" for w in s_words[lo + i1 : lo + i2]]
        if tag in ("replace", "insert"):
            diff_lines += [f"+{w}" for w in q_words[j1:j2]]
    diff = "\n".join(diff_lines)
    char_start = src_tokens[lo][1]
    char_end = src_tokens[hi - 1][2]
    return QuoteMatch(
        status="mismatch",
        similarity=round(best_ratio, 3),
        matched_text=src[char_start:char_end],
        start=char_start,
        end=char_end,
        diff=diff,
    )


class Page(BaseModel):
    page: int
    text: str


def match_quote_in_pages(quote: str, pages: list[Page]) -> QuoteMatch:
    """match_quote against pages joined into one text, with the match mapped back to pages.

    Matching rules are exactly match_quote's. Each page is normalized and joined with one space, so a
    quote can span a page break; the recorded page start offsets map the match back to page numbers.
    """
    texts: list[tuple[int, str]] = []
    for p in pages:
        t = normalize(p.text)
        if t:
            texts.append((p.page, t))
    joined = " ".join(t for _, t in texts)
    starts: list[int] = []
    pos = 0
    for _, t in texts:
        starts.append(pos)
        pos += len(t) + 1

    result = match_quote(quote, joined)
    if result.start is None or result.end is None or not texts:
        return result

    def page_at(offset: int) -> int:
        return texts[max(0, bisect.bisect_right(starts, offset) - 1)][0]

    result.page = page_at(result.start)
    result.end_page = page_at(max(result.start, result.end - 1))
    return result
