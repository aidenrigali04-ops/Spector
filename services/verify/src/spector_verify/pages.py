"""A matter's records, read page by page (track D, slice 1; docs/phases/cr-case-review.md).

Reads one batch of the pages of a PDF, a photo (JPEG, PNG) or a scan (TIFF, a page to each picture in it). A picture
too tall for one page, such as a phone's of a whole conversation, becomes several. For each page it returns:

- the text layer's text (offsets into it are what spans point at) and its length;
- the page's rotation;
- a 64-bit difference hash of the rendered page, so the same page filed twice can be found;
- whether the page is blank, and whether it needs OCR (little or no text layer, but more than that on the page);
- whether a page that's a photo or a scan looks too blurred, dark or faint to read;
- a grayscale PNG of the page, for OCR and the side-by-side viewer.

Deterministic and model-free: the web app sends the pages marked ``needs_ocr`` to a model and flags any it
can't read with confidence. Nothing here guesses at text that isn't in the text layer.
"""

from __future__ import annotations

import io
import math
import warnings
from statistics import pstdev

import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_c
from PIL import Image, ImageChops, ImageFilter, ImageStat
from pydantic import BaseModel

MAX_RECORD_PAGES = 3000
"""Matches the database's page limit for a record."""

MAX_BATCH_PAGES = 50
"""Pages read in one call: bounded so one call finishes well inside the function timeout."""

RENDER_DPI = 150
"""Enough for OCR of typed records and most faxes, small enough to store every page."""

MIN_TEXT_CHARS = 40
"""Fewer text-layer characters than this on an inked page means the page is mostly image: send it to OCR, unless its
text is all it shows (see ``_only_text``)."""

BOX_SEGMENTS = 5
"""What a line or a box is drawn with, at most. Letters drawn as shapes take more."""

READER_SIDE = 2576
"""The longest side the page reader sees as it is: it shrinks a longer one first."""

LONGEST_SIDE = 8000
"""The longest side the page reader takes at all."""

BLANK_STDDEV = 2.0
"""Pixel spread (0–255) below which a rendered page may be blank paper."""

BLANK_DETAIL = 7.0
"""It is, if its clearest part scores below this too (see ``_detail``). Set on scans of near-empty sheets: bare paper,
folds, dust and a small page number score under 7; a line written in pencil scores 8 to 14."""

LEGIBLE_DETAIL = 11.0
"""Below this a photo or a scan is called hard to read (see ``_detail``). Set on typed pages: soft or dim ones a person
can still read score 13 and up, and ones too blurred, dark or faint score 11 and under."""

PHOTO_SIDE = 11 * RENDER_DPI
"""A photo's longer side as a page: US Letter's. A smaller one stays the size it is."""

PHOTO_WIDTH = PHOTO_SIDE // 2
"""The least a photo's shorter side is brought down to, however long the other is: a phone's picture of a whole
conversation would be a strip nobody can read."""

LARGEST_PAGE = 12_000_000
"""The most dots a long strip has before it's cut into pages: about six times US Letter's."""

CUT_EVERY = 2000
"""About how tall each page of such a strip is."""

CUT_ROOM = 250
"""How far up or down a cut may move, to fall between two lines."""

SEEN_TWICE = 120
"""How much of a page the next one shows again where a cut found no room between two lines: about three lines of text."""

SAME_ROW = 16
"""Two rows of dots are alike when none of their dots differ by more: a phone's pictures aren't quite even."""

LEAST_GAP = 4
"""How many rows alike make a gap to cut in."""

MAX_PHOTO_PIXELS = 100_000_000
"""More than a phone or a scanner makes. Opening a larger one takes more memory than a worker may have."""

_PHOTOS = {
    b"\xff\xd8\xff": "JPEG",
    b"\x89PNG\r\n\x1a\n": "PNG",
    b"II*\x00": "TIFF",
    b"MM\x00*": "TIFF",
}
"""How each kind of photo starts: a file is what's in it, whatever its name says."""

_NOT_OPENED = "The photo couldn't be opened. Save it as a JPEG, then add that."
_SCAN_NOT_OPENED = "The scan is damaged or incomplete. Scan it again, or save it as a PDF, then add that."
_TOO_LARGE = "The photo is larger than we read. Save a smaller copy, then add that."

_ORIENTATION = 0x0112
_SUBFILE = 0x00FE
_UPRIGHT = {
    2: Image.Transpose.FLIP_LEFT_RIGHT,
    3: Image.Transpose.ROTATE_180,
    4: Image.Transpose.FLIP_TOP_BOTTOM,
    5: Image.Transpose.TRANSPOSE,
    6: Image.Transpose.ROTATE_270,
    7: Image.Transpose.TRANSVERSE,
    8: Image.Transpose.ROTATE_90,
}
"""What stands a photo upright, for each way a camera says it was held."""

_OUTLINES = ImageFilter.Kernel(
    (3, 3), (0, 1, 0, 1, -4, 1, 0, 1, 0), scale=1, offset=128
)


class UnreadableRecord(Exception):
    """The file is not a PDF or a photo we can open (HTTP 422)."""


class PageReading(BaseModel):
    page_no: int
    text: str
    chars: int
    rotation: int
    image_hash: str
    blank: bool
    needs_ocr: bool
    hard_to_read: bool
    printed_page: str | None = None
    """The page's own number, as printed on it (``places.printed_pages``)."""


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
    if pstdev(list(sample.get_flattened_data())) >= BLANK_STDDEV:
        return False
    # A few words in pencil hardly change a whole sheet; they do change the part they're on.
    return _detail(image) < BLANK_DETAIL


def _detail(image: Image.Image) -> float:
    """How sharply the clearest part of a page stands out from the paper.

    The spread of its outlines, at half size and smoothed, so a camera's grain doesn't count as words. The clearest
    part, so a page with one line on it is judged by that line.
    """
    page = image.convert("L").resize(
        (max(1, image.width // 2), max(1, image.height // 2)), Image.Resampling.BOX
    )
    outlines = page.filter(ImageFilter.MedianFilter(3)).filter(_OUTLINES)
    # The outermost pixels aren't filtered.
    width, height = outlines.width - 2, outlines.height - 2
    across, down = 6, 8
    if width < across or height < down:
        return 0.0
    return max(
        ImageStat.Stat(
            outlines.crop(
                (
                    1 + col * width // across,
                    1 + row * height // down,
                    1 + (col + 1) * width // across,
                    1 + (row + 1) * height // down,
                )
            )
        ).stddev[0]
        for col in range(across)
        for row in range(down)
    )


Read = tuple[PageReading, bytes | None]
"""A page as read, and its PNG when somebody keeps it."""


def _only_text(page: pdfium.PdfPage, textpage: pdfium.PdfTextPage) -> bool:
    """Whether a page shows nothing but its own text, and lines or boxes around it.

    A slip sheet ("Exhibit A") has few letters and is read in full. A scan with a number stamped on it has few letters
    too, but what it says is in the picture; so is what a form filled in by hand says, or a note laid over a page.
    """
    if pdfium_c.FPDFPage_GetAnnotCount(page) != 0:
        return False
    # A letter with no code of its own is missing from the text, or stands there as another one.
    if any(
        pdfium_c.FPDFText_HasUnicodeMapError(textpage, i) != 0
        for i in range(textpage.count_chars())
    ):
        return False
    for thing in page.get_objects():
        if thing.type == pdfium_c.FPDF_PAGEOBJ_TEXT:
            mode = pdfium_c.FPDFTextObj_GetTextRenderMode(thing)
            shown = mode != pdfium_c.FPDF_TEXTRENDERMODE_INVISIBLE
        elif thing.type == pdfium_c.FPDF_PAGEOBJ_PATH:
            shown = pdfium_c.FPDFPath_CountSegments(thing) <= BOX_SEGMENTS
        else:
            # What a group holds comes after it.
            shown = thing.type == pdfium_c.FPDF_PAGEOBJ_FORM
        if not shown:
            return False
    return True


def _page(
    page_no: int,
    text: str,
    rotation: int,
    image: Image.Image,
    with_image: bool,
    only_text: bool = False,
) -> Read:
    """What a page's text and its picture say about it, and its picture's PNG: one page's picture is held at a time."""
    grey = image.convert("L")
    blank = not text.strip() and _is_blank(grey)
    chars = len(text.strip())
    needs_ocr = not blank and chars < MIN_TEXT_CHARS and not only_text
    # Judged as the page reader sees it.
    seen = grey
    if needs_ocr and max(grey.size) > READER_SIDE:
        seen = grey.copy()
        seen.thumbnail((READER_SIDE, READER_SIDE))
    reading = PageReading(
        page_no=page_no,
        text=text,
        chars=chars,
        rotation=rotation if rotation in (0, 90, 180, 270) else 0,
        image_hash=difference_hash(grey),
        blank=blank,
        needs_ocr=needs_ocr,
        hard_to_read=needs_ocr and _detail(seen) < LEGIBLE_DETAIL,
    )
    if not with_image:
        return reading, None
    buf = io.BytesIO()
    grey.save(buf, format="PNG", optimize=True)
    return reading, buf.getvalue()


def _checked_count(count: int, what: str) -> int:
    if count == 0:
        raise UnreadableRecord(f"The {what} has no pages.")
    if count > MAX_RECORD_PAGES:
        raise UnreadableRecord(
            f"The {what} has more than {MAX_RECORD_PAGES} pages, which is more than we read."
        )
    return count


def _dots(image: Image.Image) -> float:
    """How much taller than wide the picture's dots are: a fax's can be twice as tall, and it looks squashed as it is."""
    try:
        across, down = (float(d) for d in image.info["dpi"])
        ratio = across / down
    except (KeyError, TypeError, ValueError, ZeroDivisionError):
        return 1.0
    return ratio if math.isfinite(ratio) and 0.25 <= ratio <= 4 else 1.0


def _grey(image: Image.Image, size: tuple[int, int]) -> Image.Image:
    """The picture in greys at ``size``, on white where it is see-through."""
    if image.mode[0] in "IF":
        # More greys than a page has (an X-ray): spread over the ones it has.
        wide = image.convert("F")
        low, high = wide.getextrema()
        if not high > low:
            return Image.new("L", size, 255)
        by = 255 / (high - low)
        return wide.point(lambda v: v * by - low * by).convert("L").resize(size)
    if image.has_transparency_data:
        grey, seen = image.convert("LA").resize(size).split()
        return Image.composite(grey, Image.new("L", size, 255), seen)
    return image.convert("L").resize(size, Image.Resampling.LANCZOS)


def _photo_page(image: Image.Image) -> Image.Image:
    """A photo as a page: upright, in greys, and no larger than its words need to be read."""
    width, height = image.size
    if width * height > MAX_PHOTO_PIXELS:
        raise UnreadableRecord(_TOO_LARGE)
    tall = _dots(image)
    short, long = sorted((width, height * tall))
    scale = max(PHOTO_SIDE / long, PHOTO_WIDTH / short)
    scale = min(1.0, scale, math.sqrt(LARGEST_PAGE / (long * short)))
    size = (max(1, round(width * scale)), max(1, round(height * tall * scale)))
    # A JPEG can be opened at a half, a quarter or an eighth of its size, for that much less memory.
    image.draft("L", size)
    image.load()
    # Asked once it's open: a TIFF is stood upright as it opens, and then doesn't say so any more.
    turn = image.getexif().get(_ORIENTATION, 1)
    grey = _grey(image, size)
    return grey.transpose(_UPRIGHT[turn]) if turn in _UPRIGHT else grey


def _gap(rows: Image.Image) -> int | None:
    """The middle of the tallest run of rows that are all alike: nothing is written across them."""
    width, height = rows.size
    change = ImageChops.difference(
        rows.crop((0, 0, width, height - 1)), rows.crop((0, 1, width, height))
    )
    tallest = end = run = 0
    for y in range(height - 1):
        _, most = change.crop((0, y, width, y + 1)).getextrema()
        run = run + 1 if most <= SAME_ROW else 0
        if run > tallest:
            tallest, end = run, y + 1
    return end - tallest // 2 if tallest >= LEAST_GAP else None


def _cut(strip: Image.Image) -> list[Image.Image]:
    """A picture too tall for one page as several, from the top down: a phone's of a whole conversation.

    Each cut falls in the widest gap between two lines near where it's due. Where there's none, the next page begins a
    little above where the last one ends, so whatever was cut through is whole on one of them.
    """
    width, height = strip.size
    if height <= READER_SIDE:
        return [strip]
    count = math.ceil(height / CUT_EVERY)
    pages, top = [], 0
    for i in range(1, count):
        due = height * i // count
        gap = _gap(strip.crop((0, due - CUT_ROOM, width, due + CUT_ROOM)))
        bottom = due if gap is None else due - CUT_ROOM + gap
        pages.append(strip.crop((0, top, width, bottom)))
        top = bottom - SEEN_TWICE if gap is None else bottom
    return [*pages, strip.crop((0, top, width, height))]


def _fitted(page: Image.Image) -> Image.Image:
    """A picture no larger than the page reader sees: a very wide one, or a tall one among a scan's pages."""
    if max(page.size) > READER_SIDE:
        page.thumbnail((READER_SIDE, READER_SIDE))
    return page


def _read_photos(
    data: bytes, kind: str, first_page: int, last_page: int, with_images: bool
) -> tuple[int, list[Read]]:
    with warnings.catch_warnings():
        if kind == "TIFF":
            # All the library says when what describes a page is cut short. It then stops there, and gives the page
            # before it once more: a scan would lose its last pages, and nobody would know.
            for cut_short in ("Truncated File Read", "Corrupt EXIF data"):
                warnings.filterwarnings("error", message=cut_short)
        return _read_pictures(data, kind, first_page, last_page, with_images)


def _read_pictures(
    data: bytes, kind: str, first_page: int, last_page: int, with_images: bool
) -> tuple[int, list[Read]]:
    try:
        with Image.open(io.BytesIO(data), formats=(kind,)) as file:
            # A JPEG or a PNG is one page, whatever else a phone keeps in it. A TIFF is a page to a picture, apart from
            # the small copies of one that a scanner may put beside it.
            frames = [0]
            if kind == "TIFF":
                frames = []
                for i in range(getattr(file, "n_frames", 1)):
                    file.seek(i)
                    if not int(file.tag_v2.get(_SUBFILE, 0)) & 1:  # type: ignore[attr-defined]
                        frames.append(i)
            count = _checked_count(len(frames), "file")
            if count == 1:
                file.seek(frames[0])
                pages = [_fitted(p) for p in _cut(_photo_page(file))]
                count = len(pages)
                return count, [
                    _page(page_no, "", 0, pages[page_no - 1], with_images)
                    for page_no in range(first_page, min(last_page, count) + 1)
                ]
            read = []
            for page_no in range(first_page, min(last_page, count) + 1):
                file.seek(frames[page_no - 1])
                page = _fitted(_photo_page(file))
                read.append(_page(page_no, "", 0, page, with_images))
            return count, read
    except Image.DecompressionBombError as e:
        raise UnreadableRecord(_TOO_LARGE) from e
    except (
        OSError,
        SyntaxError,
        ValueError,
        TypeError,
        EOFError,
        LookupError,
        ArithmeticError,
        RuntimeError,
        UserWarning,
    ) as e:
        # Whatever a damaged file makes the library say.
        raise UnreadableRecord(
            _SCAN_NOT_OPENED if kind == "TIFF" else _NOT_OPENED
        ) from e


def layer_text(raw: str) -> str:
    """A page's text as it's kept, from what pdfium gives. ``places.py`` follows it letter by letter."""
    return (
        raw.replace("\r\n", "\n")
        .replace("\r", "\n")
        # What pdfium puts for the hyphen of a word broken over two lines. A soft hyphen says the same, and everything
        # that shows text or reads it knows that one.
        .replace("\ufffe", "\u00ad")
    )


def open_pdf(data: bytes) -> pdfium.PdfDocument:
    if data.startswith(b"PK\x03\x04"):
        # A zip can hold PDFs as they are, and the last of them would open as if it were the whole file.
        raise UnreadableRecord(
            "This is a zip file, not a PDF. Unzip it, then add what's in it."
        )
    try:
        return pdfium.PdfDocument(data)
    except pdfium.PdfiumError as e:
        raise UnreadableRecord("The file is not a readable PDF.") from e


def _read_pdf(
    data: bytes, first_page: int, last_page: int, with_images: bool
) -> tuple[int, list[Read]]:
    doc = open_pdf(data)
    try:
        count = _checked_count(len(doc), "PDF")
        read = []
        for page_no in range(first_page, min(last_page, count) + 1):
            page = doc[page_no - 1]
            try:
                textpage = page.get_textpage()
                try:
                    text = layer_text(textpage.get_text_range())
                    only_text = 0 < len(text.strip()) < MIN_TEXT_CHARS and _only_text(
                        page, textpage
                    )
                finally:
                    textpage.close()
                rotation = page.get_rotation() % 360
                scale = min(RENDER_DPI / 72, LONGEST_SIDE / max(1, *page.get_size()))
                image = page.render(scale=scale, grayscale=True).to_pil()
            finally:
                page.close()
            read.append(_page(page_no, text, rotation, image, with_images, only_text))
        return count, read
    finally:
        doc.close()


def read_pages(
    data: bytes, first_page: int, last_page: int, with_images: bool = True
) -> tuple[PagesReading, dict[int, bytes]]:
    """Reads pages ``first_page``..``last_page`` (1-based, inclusive, clipped to the document).

    Returns the readings and each page's PNG, unless nobody keeps them: making one is the slowest part. Run it in an
    isolated worker: pdfium and the photo readers are native code.
    """
    kind = next((k for start, k in _PHOTOS.items() if data.startswith(start)), None)
    count, read = (
        _read_photos(data, kind, first_page, last_page, with_images)
        if kind
        else _read_pdf(data, first_page, last_page, with_images)
    )
    images = {r.page_no: png for r, png in read if png is not None}
    return PagesReading(page_count=count, pages=[r for r, _ in read]), images
