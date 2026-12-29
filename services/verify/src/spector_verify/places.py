"""Where a page's words stand on its image, and the number printed on it (Case Review, slice 2).

For one page of a PDF with a text layer: a box for each word, so a passage can be marked on the page's image as well as
in its text, and what the page itself is numbered, which is what people cite it by. Both are read from the original when
the page is opened. Nothing is guessed: a letter whose place isn't certain has none, and a number counts as the page's
only when it says so ("Page 4 of 12") or when the page before or after goes on counting.

A scan has no text layer, so it has neither.
"""

from __future__ import annotations

import ctypes
import re
from dataclasses import dataclass

import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_c
from pydantic import BaseModel

from .pages import UnreadableRecord, layer_text, open_pdf

SIDE = 10_000
"""Boxes are in parts of ten thousand of the page's width and height, as its image shows it."""

MARGIN = SIDE * 12 // 100
"""How far from the top or the bottom a page's number is looked for."""

APART = 2.0
"""A gap this many letter heights wide parts two things on one line: a title on the left, a number on the right."""

MAX_PRINTED = 40
"""The longest number kept. Matches ``evidence_spans.printed_page``."""


class PagePlaces(BaseModel):
    text: str
    """The page's text layer, exactly as the page's first reading kept it: the places are in this text."""
    words: list[tuple[int, int, int, int, int, int]]
    """Each word: where it starts and ends in ``text`` (in UTF-16 units, as a browser counts), then left, top, right
    and bottom on the image."""
    printed_page: str | None
    """The page's own number, as printed: "12", or a production number such as "SMITH 000123"."""


@dataclass
class _Word:
    start: int
    end: int
    text: str
    box: tuple[int, int, int, int]


def _shown(
    page: pdfium.PdfPage, box: tuple[float, float, float, float]
) -> tuple[int, int, int, int] | None:
    """A box in the page's own measure as its image shows it, turned and cropped as that is; none when it's off it."""
    xs, ys = [], []
    for x, y in ((box[0], box[1]), (box[2], box[3])):
        across, down = ctypes.c_int(), ctypes.c_int()
        pdfium_c.FPDF_PageToDevice(page, 0, 0, SIDE, SIDE, 0, x, y, across, down)
        xs.append(min(SIDE, max(0, across.value)))
        ys.append(min(SIDE, max(0, down.value)))
    left, right, top, bottom = min(xs), max(xs), min(ys), max(ys)
    return (left, top, right, bottom) if right > left and bottom > top else None


def _letter(
    page: pdfium.PdfPage, textpage: pdfium.PdfTextPage, i: int
) -> tuple[int, int, int, int] | None:
    # The whole height of the line, whatever the letter; some fonts don't say what that is.
    for loose in (True, False):
        try:
            box = _shown(page, textpage.get_charbox(i, loose=loose))
        except pdfium.PdfiumError:
            continue
        if box:
            return box
    return None


def _words(
    page: pdfium.PdfPage, textpage: pdfium.PdfTextPage
) -> tuple[str, list[_Word]]:
    raw = textpage.get_text_range()
    words: list[_Word] = []
    # Where we are in what pdfium gave, and in the text as it's kept: a line's end is one letter less there.
    given = kept = 0
    start = 0
    letters: list[str] = []
    sides: list[tuple[int, int, int, int]] = []
    lost = False

    def ended() -> None:
        nonlocal lost
        if sides and not lost:
            words.append(
                _Word(
                    start,
                    kept,
                    "".join(letters),
                    (
                        min(b[0] for b in sides),
                        min(b[1] for b in sides),
                        max(b[2] for b in sides),
                        max(b[3] for b in sides),
                    ),
                )
            )
        letters.clear()
        sides.clear()
        lost = False

    for n, ch in enumerate(raw):
        size = 2 if ord(ch) > 0xFFFF else 1
        if ch.isspace():
            ended()
            if not (ch == "\r" and raw[n + 1 : n + 2] == "\n"):
                kept += size
            given += size
            continue
        if not letters:
            start = kept
        letters.append(ch)
        if ch == "\ufffe":
            # The hyphen of a word broken over two lines: a piece on each.
            kept += size
            given += size
            ended()
            continue
        i = pdfium_c.FPDFText_GetCharIndexFromTextIndex(textpage, given)
        if i >= 0 and pdfium_c.FPDFText_GetUnicode(textpage, i) == ord(ch):
            # An accent of its own may take no room.
            if box := _letter(page, textpage, i):
                sides.append(box)
        else:
            # Not the letter the text has there: its word's place isn't certain, so it has none.
            lost = True
        given += size
        kept += size
    ended()
    return layer_text(raw), words


# ───────────────────────────── the number printed on it ─────────────────────────────

_SAID = re.compile(
    r"\b(?:page|pg\.?|p\.)\s*(\d{1,4})(?:\s*(?:of|/)\s*\d{1,4})?\b(?![/.:]\d)",
    re.IGNORECASE,
)
_ALONE = re.compile(r"[-–—\s]*(\d{1,4})[-–—\s]*")
_STAMP = re.compile(r"\b([A-Z][A-Z0-9_.&-]*[ _-]?)(\d{4,10})\b")


def _edges(words: list[_Word]) -> list[str]:
    """What stands at the top and the bottom of a page, piece by piece."""
    pieces: list[list[_Word]] = []
    for w in words:
        if not (w.box[3] <= MARGIN or w.box[1] >= SIDE - MARGIN):
            continue
        last = pieces[-1][-1] if pieces else None
        height = w.box[3] - w.box[1]
        if (
            last
            and min(last.box[3], w.box[3]) - max(last.box[1], w.box[1]) > height / 2
            and 0 <= w.box[0] - last.box[2] + height < (APART + 1) * height
        ):
            pieces[-1].append(w)
        else:
            pieces.append([w])
    return [" ".join(w.text for w in p) for p in pieces]


def _stamps(pieces: list[str]) -> set[tuple[str, int]]:
    return {(m[1], int(m[2])) for p in pieces for m in _STAMP.finditer(p)}


def _alone(pieces: list[str]) -> set[int]:
    return {int(m[1]) for p in pieces if (m := _ALONE.fullmatch(p))}


def _printed(here: list[str], beside: list[tuple[int, list[str]]]) -> str | None:
    """The page's own number, from what's at its edges and at those of the pages beside it (-1 before, 1 after).

    A production number first: it's one of a kind in a case, and people cite by it. Then what says it's the page. A
    number by itself may be anything, a room or a year, so like a production number it has to go on counting.
    """
    for piece in here:
        for m in _STAMP.finditer(piece):
            if any((m[1], int(m[2]) + by) in _stamps(p) for by, p in beside):
                return m[0] if len(m[0]) <= MAX_PRINTED else None
    said = {m[1] for piece in here for m in _SAID.finditer(piece)}
    if said:
        # Two that differ: a page of one document inside another. Which of them is meant isn't ours to say.
        return said.pop() if len(said) == 1 else None
    counted = {n for n in _alone(here) if any(n + by in _alone(p) for by, p in beside)}
    return str(counted.pop()) if len(counted) == 1 else None


def read_places(data: bytes, page_no: int) -> PagePlaces:
    """Where the words of page ``page_no`` (1-based) stand. Run it in an isolated worker, as ``read_pages``."""
    if not data.lstrip().startswith(b"%PDF") and b"%PDF" not in data[:1024]:
        raise UnreadableRecord("Only a PDF says where its words stand.")
    doc = open_pdf(data)
    try:
        if page_no > len(doc):
            raise UnreadableRecord("The PDF has no such page.")

        def read(no: int) -> tuple[str, list[_Word]]:
            page = doc[no - 1]
            try:
                textpage = page.get_textpage()
                try:
                    return _words(page, textpage)
                finally:
                    textpage.close()
            finally:
                page.close()

        text, words = read(page_no)
        beside = [
            (by, _edges(read(page_no + by)[1]))
            for by in (-1, 1)
            if 1 <= page_no + by <= len(doc)
        ]
        return PagePlaces(
            text=text,
            words=[(w.start, w.end, *w.box) for w in words],
            printed_page=_printed(_edges(words), beside),
        )
    finally:
        doc.close()
