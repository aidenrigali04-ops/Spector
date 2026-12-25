"""Reading a matter's records page by page (track D, slice 1)."""

from __future__ import annotations

import hashlib
import io

import pypdfium2 as pdfium
import pytest
from conftest import make_text_pdf
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from pypdf import PdfReader, PdfWriter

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


def test_an_image_only_page_needs_ocr():
    reading, images = read_pages(scanned_page_pdf(), 1, 1)
    page = reading.pages[0]
    assert page.chars == 0 and not page.blank and page.needs_ocr
    assert Image.open(io.BytesIO(images[1])).size[0] > 1000


def test_rotation_is_reported():
    reading, _ = read_pages(rotated(make_text_pdf([VISIT]), 90), 1, 1)
    assert reading.pages[0].rotation == 90


def test_a_batch_is_clipped_to_the_document():
    reading, images = read_pages(make_text_pdf([VISIT, VISIT, VISIT]), 2, 50)
    assert [p.page_no for p in reading.pages] == [2, 3]
    assert sorted(images) == [2, 3]


def test_a_file_that_is_not_a_pdf_is_unreadable():
    with pytest.raises(UnreadableRecord):
        read_pages(b"not a pdf at all", 1, 1)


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
