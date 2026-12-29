"""Reading a matter's records page by page (track D, slice 1)."""

from __future__ import annotations

import hashlib
import io
import itertools
import struct
import zipfile

import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_c
import pytest
from conftest import make_text_pdf
from fastapi.testclient import TestClient
from PIL import (
    Image,
    ImageChops,
    ImageDraw,
    ImageFilter,
    ImageFont,
    TiffImagePlugin,
)
from pypdf import PdfReader, PdfWriter
from pypdf.annotations import FreeText

from spector_verify import app as app_module
from spector_verify.pages import UnreadableRecord, read_pages

VISIT = "VALLEY ORTHOPEDICS. Visit note 03/12/2025. Patient reports lower back pain after a motor vehicle collision."


def scanned_page_pdf() -> bytes:
    """One page that is only an image of typed text, like a fax: ink, but no text layer."""
    img = Image.new("L", (1275, 1650), 255)
    draw = ImageDraw.Draw(img)
    for i in range(30):
        draw.text(
            (100, 100 + i * 45),
            f"Line {i}: patient seen for follow up, lumbar strain",
            fill=0,
        )
    return photo_pdf(img)


def pay_stub(lines: int = 30) -> Image.Image:
    """A typed page at 12 points, as a photo of one arrives."""
    img = Image.new("L", (1275, 1650), 245)
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=25)
    for i in range(lines):
        draw.text((100, 100 + i * 45), f"Gross pay $1,284.50, week {i}", 20, font)
    return img


def photo_pdf(img: Image.Image) -> bytes:
    jpeg = io.BytesIO()
    img.save(jpeg, format="JPEG")
    doc = pdfium.PdfDocument.new()
    page = doc.new_page(612, 792)
    image = pdfium.PdfImage.new(doc)
    image.load_jpeg(io.BytesIO(jpeg.getvalue()))
    image.set_matrix(pdfium.PdfMatrix().scale(612, 792))
    page.insert_obj(image)
    page.gen_content()
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def rotated(pdf: bytes, degrees: int) -> bytes:
    reader = PdfReader(io.BytesIO(pdf))
    writer = PdfWriter()
    for p in reader.pages:
        writer.add_page(p)
        writer.pages[-1].rotate(degrees)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def test_reads_text_pages_with_their_text_and_a_hash():
    pdf = make_text_pdf(
        [
            VISIT,
            "BILLING STATEMENT. CPT 99213 office visit, charge $185.00, date of service 03/12/2025.",
        ]
    )
    reading, images = read_pages(pdf, 1, 50)
    assert reading.page_count == 2
    first, second = reading.pages
    assert first.page_no == 1 and "VALLEY ORTHOPEDICS" in first.text
    assert first.chars >= 40 and not first.needs_ocr and not first.blank
    assert len(first.image_hash) == 16 and first.image_hash != second.image_hash
    assert images[1].startswith(b"\x89PNG")


def test_a_word_broken_over_two_lines_is_one_word_with_a_soft_hyphen():
    pdf = make_text_pdf([["The daily medica-", "tion was changed on the first visit."]])
    reading, _ = read_pages(pdf, 1, 1)
    assert "The daily medica\u00adtion was changed" in reading.pages[0].text
    assert "\ufffe" not in reading.pages[0].text


def test_the_same_page_twice_has_the_same_hash():
    reading, _ = read_pages(
        make_text_pdf(
            [VISIT, "Something else entirely, a different page of the record.", VISIT]
        ),
        1,
        3,
    )
    assert reading.pages[0].image_hash == reading.pages[2].image_hash
    assert reading.pages[0].image_hash != reading.pages[1].image_hash


def test_blank_pages_are_blank_and_not_sent_to_ocr(scanned_pdf):
    reading, _ = read_pages(scanned_pdf, 1, 2)
    assert [p.blank for p in reading.pages] == [True, True]
    assert [p.needs_ocr for p in reading.pages] == [False, False]


def sheet(words: str = "", size: int = 36, ink: int = 150, at=(200, 700)):
    """A scanned sheet of paper, not quite even, with nothing on it but these words."""
    img = Image.new("L", (1275, 1650), 250)
    img = ImageChops.add(img, Image.effect_noise(img.size, 2), 1, -128)
    ImageDraw.Draw(img).text(at, words, ink, ImageFont.load_default(size=size))
    return img


def folded() -> Image.Image:
    img = sheet()
    ImageDraw.Draw(img).line((0, 550, 1275, 556), 215, 3)
    return img


def dusty() -> Image.Image:
    img = sheet()
    for n in range(12):
        x, y = 90 + 370 * n % 1100, 120 + 610 * n % 1400
        ImageDraw.Draw(img).ellipse((x, y, x + 3, y + 3), 70)
    return img


@pytest.mark.parametrize(
    ("scan", "blank"),
    [
        (sheet(), True),
        (folded(), True),
        (dusty(), True),
        (sheet("12", 22, 40, (630, 1580)), True),
        (sheet("I agree. T. Ortiz"), False),
        (sheet("Void", 30, 130), False),
    ],
    ids=["bare", "folded", "dusty", "a page number", "a pencil note", "one word"],
)
def test_a_sheet_with_a_short_note_in_pencil_is_not_blank(scan, blank):
    for data in (photo_pdf(scan), saved(scan, "TIFF")):
        [page] = read_pages(data, 1, 1, with_images=False)[0].pages
        assert page.blank is blank and page.needs_ocr is not blank


def test_an_image_only_page_needs_ocr():
    reading, images = read_pages(scanned_page_pdf(), 1, 1)
    page = reading.pages[0]
    assert page.chars == 0 and not page.blank and page.needs_ocr
    assert Image.open(io.BytesIO(images[1])).size[0] > 1000


def laid_over(page: bytes, over: bytes) -> bytes:
    """One page with another drawn on top of it, as a stamp is."""
    writer = PdfWriter()
    writer.append(PdfReader(io.BytesIO(page)))
    writer.pages[0].merge_page(PdfReader(io.BytesIO(over)).pages[0])
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def drawn_on(pdf: bytes, *shapes: list[tuple[float, float]], curved=False) -> bytes:
    """A page with these outlines drawn on it."""
    doc = pdfium.PdfDocument(pdf)
    page = doc[0]
    for (x, y), *rest in shapes:
        path = pdfium_c.FPDFPageObj_CreateNewPath(x, y)
        for x2, y2 in rest:
            if curved:
                pdfium_c.FPDFPath_BezierTo(path, x2, y, x, y2, x2, y2)
            else:
                pdfium_c.FPDFPath_LineTo(path, x2, y2)
        pdfium_c.FPDFPath_Close(path)
        pdfium_c.FPDFPath_SetDrawMode(path, pdfium_c.FPDF_FILLMODE_NONE, True)
        pdfium_c.FPDFPage_InsertObject(page, path)
    page.gen_content()
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


SLIP = make_text_pdf([["EXHIBIT A", "Bills"]])
BOX = [(60, 690), (300, 690), (300, 750), (60, 750)]
LETTERS = [
    [
        (60 + i * 20 + x, 500 + y)
        for x, y in ((0, 0), (9, 4), (2, 9), (11, 14), (0, 18), (7, 22))
    ]
    for i in range(12)
]


@pytest.mark.parametrize(
    "pdf",
    [SLIP, drawn_on(SLIP, BOX, [(60, 680), (300, 680)]), make_text_pdf(["B"])],
    ids=["a slip sheet", "one in a box, with a line under it", "one letter"],
)
def test_a_short_page_that_shows_only_its_text_is_read_in_full(pdf):
    reading, _ = read_pages(pdf, 1, 1)
    page = reading.pages[0]
    assert page.text.strip() in ("EXHIBIT A\nBills", "B") and not page.blank
    assert not page.needs_ocr and not page.hard_to_read


def with_note(pdf: bytes) -> bytes:
    writer = PdfWriter()
    writer.append(PdfReader(io.BytesIO(pdf)))
    note = FreeText(text="Received March 4", rect=(60, 500, 300, 540))
    writer.add_annotation(page_number=0, annotation=note)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


@pytest.mark.parametrize(
    "pdf",
    [
        laid_over(scanned_page_pdf(), make_text_pdf(["SMITH 000123"])),
        drawn_on(make_text_pdf(["SMITH 000123"]), *LETTERS),
        drawn_on(make_text_pdf(["SMITH 000123"]), *LETTERS, curved=True),
        with_note(SLIP),
        make_text_pdf(["EXHIBIT A"]).replace(b"BT /F1", b"BT 3 Tr /F1"),
        make_text_pdf(["EXHIBIT A"]).replace(
            b"/BaseFont /Helvetica",
            b"/BaseFont /Helvetica /Encoding << /Differences [65 /g1 /g2 /g3 /g4 /g5] >>",
        ),
    ],
    ids=[
        "a scan with a number stamped on it",
        "letters drawn as shapes",
        "letters drawn as curves",
        "a note laid over it",
        "words nobody sees",
        "letters with no code",
    ],
)
def test_a_short_page_that_shows_more_than_its_text_still_needs_ocr(pdf):
    reading, _ = read_pages(pdf, 1, 1)
    page = reading.pages[0]
    assert 0 < page.chars < 40 and page.needs_ocr and not page.blank


def test_rotation_is_reported():
    reading, _ = read_pages(rotated(make_text_pdf([VISIT]), 90), 1, 1)
    assert reading.pages[0].rotation == 90


def test_a_batch_is_clipped_to_the_document():
    reading, images = read_pages(make_text_pdf([VISIT, VISIT, VISIT]), 2, 50)
    assert [p.page_no for p in reading.pages] == [2, 3]
    assert sorted(images) == [2, 3]


def test_a_zip_of_pdfs_is_not_read_as_one_of_them():
    # Stored as they are, the first of them begins within the part of a file where a PDF's reader looks for one.
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, "w") as out:
        out.writestr("police report.pdf", make_text_pdf([VISIT, VISIT]))
        out.writestr("hospital bill.pdf", make_text_pdf([VISIT]))
    assert b"%PDF-" in packed.getvalue()[:1024]
    with pytest.raises(UnreadableRecord, match="zip file.*Unzip it"):
        read_pages(packed.getvalue(), 1, 50)


def test_a_page_larger_than_the_page_reader_takes_is_brought_down_to_it():
    # A phone's picture of a whole web page, as a PDF: 200 inches long.
    doc = pdfium.PdfDocument.new()
    doc.new_page(390, 14_400).gen_content()
    out = io.BytesIO()
    doc.save(out)
    _, images = read_pages(out.getvalue(), 1, 1)
    assert page_image(images).size == (217, 8000)


def test_a_file_that_is_not_a_pdf_is_unreadable():
    with pytest.raises(UnreadableRecord):
        read_pages(b"not a pdf at all", 1, 1)


# ───────────────────────────── photos and scans ─────────────────────────────


def saved(img: Image.Image, kind: str, **how) -> bytes:
    out = io.BytesIO()
    img.save(out, format=kind, **how)
    return out.getvalue()


def page_image(images: dict[int, bytes], page_no: int = 1) -> Image.Image:
    return Image.open(io.BytesIO(images[page_no]))


def dark_corner(img: Image.Image) -> str:
    """Which corner of a page marked in one corner is the dark one."""
    w, h = img.size
    spots = {
        "top left": (w // 8, h // 8),
        "top right": (w - w // 8, h // 8),
        "bottom left": (w // 8, h - h // 8),
        "bottom right": (w - w // 8, h - h // 8),
    }
    return min(spots, key=lambda k: img.getpixel(spots[k]))


def marked(size: tuple[int, int] = (900, 1200), mode: str = "RGB") -> Image.Image:
    """A pale page with its top left quarter dark."""
    img = Image.new("L", size, 240)
    img.paste(20, (0, 0, size[0] // 3, size[1] // 3))
    return img.convert(mode)


@pytest.mark.parametrize("kind", ["JPEG", "PNG", "TIFF"])
def test_a_photo_is_one_page_to_read_from_its_image(kind):
    reading, images = read_pages(saved(pay_stub().convert("RGB"), kind), 1, 50)
    assert reading.page_count == 1
    [page] = reading.pages
    assert page.text == "" and page.needs_ocr and not page.blank
    assert not page.hard_to_read and len(page.image_hash) == 16
    assert page_image(images).size == (1275, 1650)


@pytest.mark.parametrize("held", range(1, 9))
@pytest.mark.parametrize("kind", ["JPEG", "PNG", "TIFF"])
def test_a_photo_stands_upright_however_the_phone_was_held(kind, held):
    # The camera saves what it saw, turned, and says how it was held.
    turned = {
        1: marked(),
        2: marked().transpose(Image.Transpose.FLIP_LEFT_RIGHT),
        3: marked().transpose(Image.Transpose.ROTATE_180),
        4: marked().transpose(Image.Transpose.FLIP_TOP_BOTTOM),
        5: marked().transpose(Image.Transpose.TRANSPOSE),
        6: marked().transpose(Image.Transpose.ROTATE_90),
        7: marked().transpose(Image.Transpose.TRANSVERSE),
        8: marked().transpose(Image.Transpose.ROTATE_270),
    }[held]
    exif = Image.Exif()
    exif[0x0112] = held
    _, images = read_pages(saved(turned, kind, exif=exif), 1, 1)
    page = page_image(images)
    assert page.size == (900, 1200)
    assert dark_corner(page) == "top left"


def test_a_large_photo_is_kept_at_a_page_s_size_and_a_small_one_as_it_is():
    _, images = read_pages(saved(marked((4032, 3024)), "JPEG"), 1, 1)
    assert page_image(images).size == (1650, 1238)
    _, images = read_pages(saved(marked((300, 200)), "PNG"), 1, 1)
    assert page_image(images).size == (300, 200)


def conversation(size: tuple[int, int] = (1170, 14_000)) -> Image.Image:
    """A phone's picture of a whole conversation: messages of a few lines, on either side."""
    img = Image.new("RGB", size, "white")
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=48)
    y, n = 60, 0
    while y < size[1] - 300:
        lines, left = 1 + n % 4, 40 + 300 * (n % 2)
        draw.rounded_rectangle(
            (left, y, left + 780, y + 40 + 62 * lines),
            36,
            fill="#e9e9eb" if n % 2 else "#0b84fe",
        )
        for i in range(lines):
            words = f"{n}.{i} You said Friday, not Monday"
            draw.text((left + 36, y + 16 + 62 * i), words, "black", font)
        y, n = y + 60 + 62 * lines, n + 1
    return img


def rows_alike(page: Image.Image, y: int) -> bool:
    """Whether two rows of a page are the same, near enough: nothing is written across them."""
    a, b = (page.crop((0, r, page.width, r + 1)) for r in (y, y + 1))
    return ImageChops.difference(a, b).getextrema()[1] <= 16


def test_a_conversation_in_one_picture_is_cut_into_pages_between_its_lines():
    data = saved(conversation(), "PNG")
    reading, images = read_pages(data, 1, 50)
    assert reading.page_count == 5 and sorted(images) == [1, 2, 3, 4, 5]
    pages = [page_image(images, n) for n in range(1, 6)]
    # Wide enough to read, and no taller than the page reader sees.
    assert {p.width for p in pages} == {825}
    assert max(p.height for p in pages) <= 2576
    # Nothing is left out, nothing is there twice, and no line is cut through.
    assert sum(p.height for p in pages) == 9872
    assert all(rows_alike(p, p.height - 2) for p in pages[:-1])
    assert all(rows_alike(p, 0) for p in pages[1:])
    assert all(p.needs_ocr and not p.hard_to_read for p in reading.pages)
    # The same pages however few are asked for at once.
    again, some = read_pages(data, 4, 4)
    assert again.page_count == 5 and [p.page_no for p in again.pages] == [4]
    assert some[4] == images[4]


def test_a_long_picture_without_gaps_shows_a_little_of_each_page_again():
    # A receipt photographed on a table: no row is like the next.
    receipt = Image.effect_noise((825, 6000), 60)
    _, images = read_pages(saved(receipt, "PNG"), 1, 50)
    pages = [page_image(images, n) for n in sorted(images)]
    assert [p.height for p in pages] == [2000, 2120, 2120]
    for above, below in itertools.pairwise(pages):
        end = above.crop((0, above.height - 120, 825, above.height))
        assert end.tobytes() == below.crop((0, 0, 825, 120)).tobytes()


def test_other_pictures_are_no_longer_than_the_page_reader_sees():
    # A very wide one is one page: cutting it would cut its lines.
    reading, images = read_pages(saved(marked((14_000, 1170)), "PNG"), 1, 50)
    assert reading.page_count == 1 and page_image(images).size == (2576, 215)
    # So is each picture in a scan of several, whatever its shape.
    scan = saved(
        pay_stub(),
        "TIFF",
        save_all=True,
        append_images=[conversation().convert("L")],
    )
    reading, images = read_pages(scan, 1, 50)
    assert reading.page_count == 2 and page_image(images, 2).size == (215, 2576)
    # A phone's ordinary picture stays whole.
    reading, images = read_pages(saved(conversation((1320, 2868)), "PNG"), 1, 50)
    assert reading.page_count == 1 and page_image(images).size == (825, 1792)
    # However long a picture is, its pages take no more room than a few do.
    _, images = read_pages(saved(marked((600, 60_000)), "PNG"), 1, 50)
    sizes = [page_image(images, n).size for n in sorted(images)]
    assert sum(w * h for w, h in sizes) <= 12_100_000


def test_a_scan_is_a_page_to_each_picture_in_it_apart_from_small_copies():
    pages = [pay_stub(n) for n in (3, 9, 15)]
    small = pages[0].resize((130, 160))
    scan = io.BytesIO()
    with TiffImagePlugin.AppendingTiffWriter(scan, True) as out:
        for img, copy in [(pages[0], 0), (small, 1), (pages[1], 0), (pages[2], 0)]:
            img.save(out, format="TIFF", tiffinfo={254: copy})
            out.newFrame()
    reading, images = read_pages(scan.getvalue(), 2, 50)
    assert reading.page_count == 3
    assert [p.page_no for p in reading.pages] == [2, 3] and sorted(images) == [2, 3]
    alone, _ = read_pages(saved(pages[1], "TIFF"), 1, 1)
    assert reading.pages[0].image_hash == alone.pages[0].image_hash


def test_a_fax_with_tall_dots_is_not_squashed():
    fax = pay_stub().convert("1").resize((1728, 1078))
    data = saved(fax, "TIFF", dpi=(204, 98), compression="group4")
    _, images = read_pages(data, 1, 1)
    width, height = page_image(images).size
    assert height / width == pytest.approx(1078 * 204 / 98 / 1728, abs=0.01)


def test_what_is_see_through_is_white_and_deep_greys_keep_their_picture():
    clear = Image.new("RGBA", (400, 300), (0, 0, 0, 0))
    clear.paste((0, 0, 0, 255), (0, 0, 100, 100))
    _, images = read_pages(saved(clear, "PNG"), 1, 1)
    page = page_image(images)
    assert page.getpixel((10, 10)) < 20 and page.getpixel((390, 290)) == 255

    # An X-ray's 65,536 greys, all of them in the top of the range.
    rows = [
        [60000 if x < 100 and y < 100 else 40000 for x in range(400)]
        for y in range(300)
    ]
    xray = Image.frombytes(
        "I;16", (400, 300), b"".join(struct.pack("<400H", *r) for r in rows)
    )
    reading, images = read_pages(saved(xray, "TIFF"), 1, 1)
    page = page_image(images)
    assert page.getpixel((10, 10)) == 255 and page.getpixel((390, 290)) == 0
    assert not reading.pages[0].blank


@pytest.mark.parametrize(
    "data",
    [
        saved(marked(), "JPEG")[:4000],  # cut short on its way
        b"\xff\xd8\xff" + b"nothing like a photo" * 20,
        b"\x89PNG\r\n\x1a\n" + b"\x00" * 40,
        b"II*\x00\x08\x00\x00\x00\xff\xff",
        b"II*\x00\x00\x00\x00\x00",
    ],
)
def test_a_photo_that_does_not_open_says_so(data):
    with pytest.raises(UnreadableRecord, match="photo|scan|no pages"):
        read_pages(data, 1, 1)


def fax(pages: int = 6) -> bytes:
    """A fax machine's file: a picture to a page, each with its own description somewhere among them."""
    first, *rest = [pay_stub(3 + 3 * n).convert("1") for n in range(pages)]
    return saved(first, "TIFF", save_all=True, append_images=rest, compression="group4")


def described(scan: bytes) -> list[int]:
    """Where each page of a scan is described."""
    [at] = struct.unpack("<I", scan[4:8])
    places = []
    while at:
        places.append(at)
        [entries] = struct.unpack("<H", scan[at : at + 2])
        end = at + 2 + 12 * entries
        [at] = struct.unpack("<I", scan[end : end + 4])
    return places


def with_wrong(scan: bytes, page: int, tag: int, value: int) -> bytes:
    """A scan where one page's description is wrong about one thing."""
    at = described(scan)[page - 1]
    [entries] = struct.unpack("<H", scan[at : at + 2])
    damaged = bytearray(scan)
    for entry in range(at + 2, at + 2 + 12 * entries, 12):
        if struct.unpack("<H", scan[entry : entry + 2]) == (tag,):
            damaged[entry + 8 : entry + 12] = struct.pack("<I", value)
    assert damaged != scan
    return bytes(damaged)


@pytest.mark.parametrize(
    ("tag", "value"),
    [(273, 0x7FFFFFF0), (279, 0x7FFFFFF0), (259, 12_345), (256, 0)],
    ids=["where it is", "how long it is", "how it is packed", "no width"],
)
def test_a_scan_with_one_damaged_page_is_refused_not_shortened(tag, value):
    reading, _ = read_pages(fax(), 1, 50, with_images=False)
    assert reading.page_count == 6
    with pytest.raises(UnreadableRecord, match="scan is damaged or incomplete"):
        read_pages(with_wrong(fax(), 4, tag, value), 1, 50, with_images=False)


def test_a_scan_cut_short_is_refused_wherever_it_ends():
    whole = fax()
    places = described(whole)
    for at in [places[3] + 1, places[3] + 40, places[5] - 10, len(whole) - 3]:
        with pytest.raises(UnreadableRecord, match="scan is damaged or incomplete"):
            read_pages(whole[:at], 1, 50, with_images=False)


def test_a_photo_larger_than_a_worker_can_hold_is_refused_before_it_is_opened():
    # 40,000 by 40,000 white dots are a few kilobytes as a file, and 1.6 GB open.
    vast = saved(Image.new("1", (40_000, 40_000), 1), "PNG")
    assert len(vast) < 1_000_000
    with pytest.raises(UnreadableRecord, match="larger than we read"):
        read_pages(vast, 1, 1)


# ───────────────────────────── the endpoint ─────────────────────────────

STORAGE = "https://project.supabase.co"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SPECTOR_STORAGE_ORIGINS", STORAGE)
    monkeypatch.delenv("SPECTOR_VERIFY_KEY", raising=False)
    return TestClient(app_module.app)


def body(pdf: bytes, **over):
    b = {
        "source_url": f"{STORAGE}/storage/v1/object/sign/evidence/f.pdf?token=t",
        "sha256": hashlib.sha256(pdf).hexdigest(),
        "first_page": 1,
        "last_page": 50,
        "image_upload_urls": {
            "1": f"{STORAGE}/storage/v1/object/upload/sign/evidence/p1.png?token=u"
        },
    }
    b.update(over)
    return b


def test_endpoint_reads_the_batch_and_uploads_page_images(client, monkeypatch):
    pdf = make_text_pdf([VISIT])
    uploaded: dict[str, bytes] = {}

    async def fake_fetch(url: str, max_bytes: int) -> bytes:
        return pdf

    async def fake_put(url: str, png: bytes) -> None:
        uploaded[url] = png

    monkeypatch.setattr(app_module, "fetch_record", fake_fetch)
    monkeypatch.setattr(app_module, "put_page_image", fake_put)
    r = client.post("/v1/records/pages", json=body(pdf))
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["page_count"] == 1
    assert data["pages"][0]["image_uploaded"] is True
    assert "VALLEY ORTHOPEDICS" in data["pages"][0]["text"]
    assert list(uploaded) == [body(pdf)["image_upload_urls"]["1"]]


def test_endpoint_refuses_a_file_that_does_not_match_its_hash(client, monkeypatch):
    pdf = make_text_pdf([VISIT])

    async def fake_fetch(url: str, max_bytes: int) -> bytes:
        return pdf + b"tampered"

    monkeypatch.setattr(app_module, "fetch_record", fake_fetch)
    r = client.post("/v1/records/pages", json=body(pdf))
    assert r.status_code == 422
    assert "doesn't match" in r.json()["detail"]


def test_endpoint_only_fetches_from_and_uploads_to_storage(client):
    pdf = make_text_pdf([VISIT])
    r = client.post(
        "/v1/records/pages", json=body(pdf, source_url="https://evil.example/f.pdf")
    )
    assert r.status_code == 400
    r = client.post(
        "/v1/records/pages",
        json=body(pdf, image_upload_urls={"1": "http://169.254.169.254/latest"}),
    )
    assert r.status_code == 400


def test_endpoint_bounds_the_batch(client):
    pdf = make_text_pdf([VISIT])
    assert (
        client.post(
            "/v1/records/pages", json=body(pdf, first_page=1, last_page=51)
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/v1/records/pages", json=body(pdf, first_page=0, last_page=10)
        ).status_code
        == 422
    )


@pytest.mark.parametrize(
    ("photo", "hard"),
    [
        (pay_stub(), False),
        (pay_stub(lines=2), False),
        (pay_stub().filter(ImageFilter.GaussianBlur(1.5)), False),
        (pay_stub().point(lambda v: v // 5), False),
        (pay_stub().filter(ImageFilter.GaussianBlur(4)), True),
        (pay_stub(lines=2).filter(ImageFilter.GaussianBlur(4)), True),
        (pay_stub().point(lambda v: v // 8), True),
        (pay_stub().point(lambda v: 245 - (245 - v) // 8), True),
    ],
    ids=[
        "clear",
        "two lines",
        "soft",
        "dim",
        "blurred",
        "two lines blurred",
        "dark",
        "faint",
    ],
)
def test_a_photo_too_blurred_dark_or_faint_is_hard_to_read(photo, hard):
    reading, images = read_pages(photo_pdf(photo), 1, 1, with_images=False)
    assert images == {} and reading.pages[0].needs_ocr
    assert reading.pages[0].hard_to_read is hard


def test_a_page_with_its_own_text_is_never_hard_to_read():
    reading, _ = read_pages(make_text_pdf([VISIT]), 1, 1)
    assert not reading.pages[0].hard_to_read
