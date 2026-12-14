"""A matter's records, read page by page (track D, slice 1; docs/phases/cr-case-review.md).

Reads one batch of a PDF's pages. For each page it returns:

- the text layer's text (offsets into it are what spans point at) and its length;
- the page's rotation;
- a 64-bit difference hash of the rendered page, so the same page filed twice can be found;
- whether the page is blank, and whether it needs OCR (little or no text layer, but ink on the page);
- a grayscale PNG of the page, for OCR and the side-by-side viewer.

Deterministic and model-free: the web app sends the pages marked ``needs_ocr`` to a model and flags any it
can't read with confidence. Nothing here guesses at text that isn't in the text layer.
"""

from __future__ import annotations

import io
from statistics import pstdev

import pypdfium2 as pdfium
from PIL import Image
from pydantic import BaseModel

MAX_RECORD_PAGES = 3000
"""Matches the database's page limit for a record."""

MAX_BATCH_PAGES = 50
"""Pages read in one call: bounded so one call finishes well inside the function timeout."""

RENDER_DPI = 150
"""Enough for OCR of typed records and most faxes, small enough to store every page."""

MIN_TEXT_CHARS = 40
"""Fewer text-layer characters than this on an inked page means the page is mostly image: send it to OCR."""

BLANK_STDDEV = 2.0
"""Pixel spread (0–255) below which a rendered page is treated as blank paper."""


class UnreadableRecord(Exception):
    """The file is not a PDF we can open (HTTP 422)."""


class PageReading(BaseModel):
    page_no: int
    text: str
    chars: int
    rotation: int
    image_hash: str
    blank: bool
    needs_ocr: bool


class PagesReading(BaseModel):
    page_count: int
    pages: list[PageReading]


def difference_hash(image: Image.Image) -> str:
    """dHash: 64 bits from comparing neighbouring pixels of a 9x8 grayscale thumbnail, as 16 hex characters."""
    small = image.convert("L").resize((9, 8), Image.Resampling.LANCZOS)
    px = list(small.get_flattened_data())
    bits = 0
    for row in range(8):
        for col in range(8):
            left = px[row * 9 + col]
            right = px[row * 9 + col + 1]
            bits = (bits << 1) | (1 if left > right else 0)
    return f"{bits:016x}"


def _is_blank(image: Image.Image) -> bool:
    sample = image.convert("L").resize((200, 260))
    return pstdev(list(sample.get_flattened_data())) < BLANK_STDDEV


def read_pages(
    data: bytes, first_page: int, last_page: int
) -> tuple[PagesReading, dict[int, bytes]]:
    """Reads pages ``first_page``..``last_page`` (1-based, inclusive, clipped to the document).

    Returns the readings and each page's PNG. Run it in an isolated worker: pdfium is native code.
    """
    try:
        doc = pdfium.PdfDocument(data)
    except pdfium.PdfiumError as e:
        raise UnreadableRecord("The file is not a readable PDF.") from e
    try:
        count = len(doc)
        if count == 0:
            raise UnreadableRecord("The PDF has no pages.")
        if count > MAX_RECORD_PAGES:
            raise UnreadableRecord(
                f"The PDF has more than {MAX_RECORD_PAGES} pages, which is more than we read."
            )
        last = min(last_page, count)
        readings: list[PageReading] = []
        images: dict[int, bytes] = {}
        for page_no in range(first_page, last + 1):
            page = doc[page_no - 1]
            try:
                textpage = page.get_textpage()
                try:
                    text = (
                        textpage.get_text_range()
                        .replace("\r\n", "\n")
                        .replace("\r", "\n")
                    )
                finally:
                    textpage.close()
                rotation = page.get_rotation() % 360
                image = page.render(scale=RENDER_DPI / 72, grayscale=True).to_pil()
            finally:
                page.close()
            blank = _is_blank(image) and not text.strip()
            chars = len(text.strip())
            readings.append(
                PageReading(
                    page_no=page_no,
                    text=text,
                    chars=chars,
                    rotation=rotation if rotation in (0, 90, 180, 270) else 0,
                    image_hash=difference_hash(image),
                    blank=blank,
                    needs_ocr=not blank and chars < MIN_TEXT_CHARS,
                )
            )
            buf = io.BytesIO()
            image.convert("L").save(buf, format="PNG", optimize=True)
            images[page_no] = buf.getvalue()
        return PagesReading(page_count=count, pages=readings), images
    finally:
        doc.close()
