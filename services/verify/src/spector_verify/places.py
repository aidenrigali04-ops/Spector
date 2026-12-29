"""Where a page's words stand on its image, and the number printed on it (Case Review, slice 2).

For one page of a PDF with a text layer: a box for each word, so a passage can be marked on the page's image as well as
in its text, and what the page itself is numbered, which is what people cite it by. The words are placed when the page
is opened; the number is read with the record as well, and kept with its page. Nothing is guessed: a letter whose place
isn't certain has none, and a number counts as the page's only when it says so ("Page 4 of 12") or when the page before
or after goes on counting.

A scan has no text layer, so it has neither, unless a number was stamped on it as text afterwards.
"""

from __future__ import annotations

import ctypes
import logging
import re
import time
from dataclasses import dataclass

import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_c
from pydantic import BaseModel

from .pages import PagesReading, UnreadableRecord, layer_text, open_pdf, read_pages

SIDE = 10_000
"""Boxes are in parts of ten thousand of the page's width and height, as its image shows it."""

MARGIN = SIDE * 12 // 100
"""How far from the top or the bottom a page's number is looked for."""

APART = 2.0
"""A gap this many letter heights wide parts two things on one line: a title on the left, a number on the right."""

NUMBERS_SECONDS = 10.0
"""How long the numbers of one batch of pages may take, of the two minutes its reading has. Fifty ordinary pages take
about a second; fifty of a transcript printed four to a page can take twenty. A page whose number wasn't reached gets it
when somebody opens it."""

MAX_PRINTED = 40
"""The longest number kept. Matches ``evidence_pages.printed_page``, whose check has the two shapes below."""


_log = logging.getLogger(__name__)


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


def _at_edge(box: tuple[int, int, int, int]) -> bool:
    return box[3] <= MARGIN or box[1] >= SIDE - MARGIN


def _words(
    page: pdfium.PdfPage,
    textpage: pdfium.PdfTextPage,
    edges_only: bool = False,
    until: float | None = None,
) -> tuple[str, list[_Word]]:
    """The page's text and its words' places. ``edges_only``: just the words at its top and bottom, which is quicker,
    since a word with one letter further in isn't at the edge and its other letters needn't be looked up. ``until``: when
    to give up with a ``TimeoutError``, by ``time.monotonic``."""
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
        if until is not None and n % 256 == 0 and time.monotonic() > until:
            raise TimeoutError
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
        if edges_only and lost:
            given += size
            kept += size
            continue
        i = pdfium_c.FPDFText_GetCharIndexFromTextIndex(textpage, given)
        if i >= 0 and pdfium_c.FPDFText_GetUnicode(textpage, i) == ord(ch):
            # An accent of its own may take no room.
            if box := _letter(page, textpage, i):
                sides.append(box)
                lost = edges_only and not _at_edge(box)
        else:
            # Not the letter the text has there: its word's place isn't certain, so it has none.
            lost = True
        given += size
        kept += size
    ended()
    return layer_text(raw), words


# ───────────────────────────── the number printed on it ─────────────────────────────

_SAID = re.compile(
    r"\b(?:page|pg\.?|p\.)\s*([0-9]{1,4})(?:\s*(?:of|/)\s*[0-9]{1,4})?\b(?![/.:][0-9])",
    re.IGNORECASE,
)
_ALONE = re.compile(r"[-–—\s]*([0-9]{1,4})[-–—\s]*")
_STAMP = re.compile(r"\b([A-Z][A-Z0-9_.&-]*[ _-]?)([0-9]{4,10})\b")


def _edges(words: list[_Word]) -> list[str]:
    """What stands at the top and the bottom of a page, piece by piece."""
    pieces: list[list[_Word]] = []
    for w in words:
        if not _at_edge(w.box):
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


def printed_pages(
    data: bytes, first_page: int, last_page: int, seconds: float | None = None
) -> dict[int, str]:
    """The number printed on each of pages ``first_page``..``last_page`` (1-based, inclusive, clipped to the document) that
    has one, by the same rule as when a page is opened. A page of a scan with a number stamped on it as text counts as any other. After
    ``seconds``, only those of the pages it got to."""
    until = None if seconds is None else time.monotonic() + seconds
    doc = open_pdf(data)
    try:
        edges: dict[int, list[str]] = {}
        # The page before the first and the one after the last say whether those two go on counting.
        read = range(max(1, first_page - 1), min(last_page + 1, len(doc)) + 1)
        for no in read:
            page = doc[no - 1]
            try:
                textpage = page.get_textpage()
                try:
                    edges[no] = _edges(_words(page, textpage, True, until)[1])
                except TimeoutError:
                    break
                finally:
                    textpage.close()
            finally:
                page.close()
        found = {
            no: _printed(
                edges[no], [(by, edges[no + by]) for by in (-1, 1) if no + by in edges]
            )
            for no in range(first_page, min(last_page, len(doc)) + 1)
            # Its number rests on the pages beside it, so without one of them it may be another.
            if all(n in edges for n in (no - 1, no, no + 1) if n in read)
        }
        return {no: number for no, number in found.items() if number}
    finally:
        doc.close()


def read_numbered_pages(
    data: bytes, first_page: int, last_page: int, with_images: bool = True
) -> tuple[PagesReading, dict[int, bytes]]:
    """``read_pages``, with the number printed on each page. A photo has none, and a PDF whose numbers can't be read is
    read without them: they're worth less than the pages."""
    reading, images = read_pages(data, first_page, last_page, with_images)
    if data[:1024].find(b"%PDF") >= 0:
        try:
            numbers = printed_pages(data, first_page, last_page, NUMBERS_SECONDS)
        except Exception as e:  # noqa: BLE001 - the pages themselves were read
            # Its kind only: a message may have the record's words in it.
            _log.warning("A record's page numbers weren't read: %s", type(e).__name__)
            numbers = {}
        for p in reading.pages:
            p.printed_page = numbers.get(p.page_no)
    return reading, images
