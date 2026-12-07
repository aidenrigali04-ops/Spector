"""Citation extraction (PLAN.md §4, check 1 input).

Deterministic: eyecite finds every citation in a document. No model is involved, so nothing here
can hallucinate a citation that is not in the text.
"""

from __future__ import annotations

import re
from typing import Literal

from eyecite import get_citations, resolve_citations
from eyecite.models import (
    CitationBase,
    FullCaseCitation,
    FullLawCitation,
    IdCitation,
    ShortCaseCitation,
    SupraCitation,
)
from pydantic import BaseModel

CitationType = Literal["case", "law", "short_case", "id", "supra", "other"]


class Span(BaseModel):
    start: int
    end: int


class ExtractedCitation(BaseModel):
    id: str
    """Stable within one extraction: "c<index>" in document order."""
    resolves_to: str | None = None
    """For Id./short/supra cites: the id of the full citation they refer to (None if unresolved)."""
    type: CitationType
    raw_text: str
    """The citation core, e.g. "925 F.3d 1339"."""
    normalized: str
    """eyecite's corrected form (reporter abbreviations normalized)."""
    span: Span
    """Offsets of the citation core."""
    full_span: Span
    """Offsets including case name, pin cite and parenthetical."""
    full_text: str
    volume: str | None = None
    reporter: str | None = None
    page: str | None = None
    section: str | None = None
    pin_cite: str | None = None
    year: str | None = None
    court: str | None = None
    plaintiff: str | None = None
    defendant: str | None = None
    parenthetical: str | None = None


def _type_of(c: CitationBase) -> CitationType:
    if isinstance(c, FullCaseCitation):
        return "case"
    if isinstance(c, FullLawCitation):
        return "law"
    if isinstance(c, ShortCaseCitation):
        return "short_case"
    if isinstance(c, IdCitation):
        return "id"
    if isinstance(c, SupraCitation):
        return "supra"
    return "other"


def _resolution_map(citations: list[CitationBase]) -> dict[int, int]:
    """Map the position of each short/Id./supra cite to the position of its full citation."""
    position = {id(c): i for i, c in enumerate(citations)}
    out: dict[int, int] = {}
    try:
        resolved = resolve_citations(citations)
    except Exception:  # noqa: BLE001 - resolution is best effort; unresolved stays None
        return out
    for resource, refs in resolved.items():
        target = resource.citation
        target_pos = position.get(id(target))
        if target_pos is None:
            continue
        for ref in refs:
            ref_pos = position.get(id(ref))
            if ref_pos is not None and ref_pos != target_pos:
                out[ref_pos] = target_pos
    return out


def extract_citations(text: str) -> list[ExtractedCitation]:
    # eyecite does not match across a newline, and uploaded text wraps lines at arbitrary points.
    # Flatten whitespace one character for one, so every offset still indexes the original text.
    found = get_citations(re.sub(r"\s", " ", text))
    resolves = _resolution_map(found)
    out: list[ExtractedCitation] = []
    for i, c in enumerate(found):
        start, end = c.span()
        full_start, full_end = (
            c.full_span() if hasattr(c, "full_span") else (start, end)
        )
        groups = getattr(c, "groups", {}) or {}
        md = c.metadata
        out.append(
            ExtractedCitation(
                id=f"c{i}",
                resolves_to=f"c{resolves[i]}" if i in resolves else None,
                type=_type_of(c),
                raw_text=c.matched_text(),
                normalized=c.corrected_citation(),
                span=Span(start=start, end=end),
                full_span=Span(start=full_start, end=full_end),
                full_text=text[full_start:full_end],
                volume=groups.get("volume") or groups.get("title"),
                reporter=groups.get("reporter"),
                page=groups.get("page"),
                section=groups.get("section"),
                pin_cite=getattr(md, "pin_cite", None),
                year=getattr(md, "year", None),
                court=getattr(md, "court", None),
                plaintiff=getattr(md, "plaintiff", None),
                defendant=getattr(md, "defendant", None),
                parenthetical=getattr(md, "parenthetical", None),
            )
        )
    return out
