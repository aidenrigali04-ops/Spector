"""Where a page's words stand on its image, and the number printed on it (Case Review, slice 2)."""

from __future__ import annotations

import hashlib
import io

import pytest
from conftest import make_text_pdf
from fastapi.testclient import TestClient
from PIL import Image
from pypdf import PdfReader, PdfWriter
from pypdf.generic import RectangleObject
from test_pages import STORAGE, photo_pdf, rotated

from spector_verify import app as app_module
from spector_verify.pages import UnreadableRecord, read_pages
from spector_verify.places import (
    SIDE,
    PagePlaces,
    printed_pages,
    read_numbered_pages,
    read_places,
)

NOTE = [
    "Patient seen for the left elbow on 03/12/2025.",
    "The daily medica-",
    "tion was changed at once.",
]


def said(places: PagePlaces) -> list[str]:
    units = places.text.encode("utf-16-le")
    return [units[2 * a : 2 * b].decode("utf-16-le") for a, b, *_ in places.words]


def cropped(pdf: bytes, left: int, bottom: int, right: int, top: int) -> bytes:
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(pdf)))
    writer.pages[0].cropbox = RectangleObject((left, bottom, right, top))
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def paged(*pages: tuple[str, str]) -> bytes:
    """A page to each pair: what's at its top, and what's at its foot."""
    gap = [" "] * 42
    return make_text_pdf([[top, *gap, foot] for top, foot in pages])


@pytest.mark.parametrize(
    "change",
    [
        lambda pdf: pdf,
        lambda pdf: rotated(pdf, 90),
        lambda pdf: rotated(pdf, 180),
        lambda pdf: rotated(pdf, 270),
        lambda pdf: cropped(pdf, 50, 400, 500, 760),
        lambda pdf: rotated(cropped(pdf, 50, 400, 500, 760), 90),
    ],
    ids=["upright", "90", "180", "270", "cropped", "cropped and turned"],
)
def test_each_word_s_box_is_where_its_ink_is_on_the_image(change):
    pdf = change(make_text_pdf([NOTE]))
    places = read_places(pdf, 1)
    _, images = read_pages(pdf, 1, 1)
    image = Image.open(io.BytesIO(images[1])).convert("L")
    assert len(places.words) == 16
    left_over = image.copy()
    for _, _, left, top, right, bottom in places.words:
        box = (
            left * image.width // SIDE,
            top * image.height // SIDE,
            right * image.width // SIDE + 1,
            bottom * image.height // SIDE + 1,
        )
        assert image.crop(box).getextrema()[0] < 100, "no ink in a word's box"
        left_over.paste(255, box)
    # Nearly all of it: what's outside them is the hyphen at a line's end, and a dot here and there at a box's edge.
    ink, outside = (
        i.point(lambda v: v < 100 and 1).histogram()[1] for i in (image, left_over)
    )
    assert outside < ink / 50


def test_the_places_are_in_the_text_as_the_page_s_first_reading_kept_it():
    pdf = make_text_pdf([NOTE])
    places = read_places(pdf, 1)
    assert places.text == read_pages(pdf, 1, 1)[0].pages[0].text
    assert said(places) == [
        "Patient",
        "seen",
        "for",
        "the",
        "left",
        "elbow",
        "on",
        "03/12/2025.",
        "The",
        "daily",
        "medica\xad",
        "tion",
        "was",
        "changed",
        "at",
        "once.",
    ]


def test_a_scan_has_no_places_and_no_number():
    places = read_places(photo_pdf(Image.new("L", (600, 800), 255)), 1)
    assert places.words == [] and places.printed_page is None


@pytest.mark.parametrize(
    ("pages", "printed"),
    [
        ([("Visit note", "Page 12 of 40")], "12"),
        ([("Deposition of J. Doe", "p. 7")], "7"),
        ([("a", "11"), ("b", "12"), ("c", "13")], "12"),
        ([("a", "- 11 -"), ("b", "- 12 -")], "12"),
        ([("a", "SMITH 000122"), ("b", "SMITH 000123")], "SMITH 000123"),
        ([("a", "DEF-000122"), ("Page 2 of 3", "DEF-000123")], "DEF-000123"),
    ],
)
def test_the_number_printed_on_a_page(pages, printed):
    pdf = paged(*pages)
    at = min(2, len(pages))
    assert read_places(pdf, at).printed_page == printed
    # Read with the record, on its own page or in a run of them, it's the same number.
    assert printed_pages(pdf, at, at) == {at: printed}
    assert printed_pages(pdf, 1, len(pages))[at] == printed


@pytest.mark.parametrize(
    "pages",
    [
        # By itself it may be a room or a year, and nothing beside it goes on counting.
        [("a", "12")],
        [("a", "2025"), ("b", "2025")],
        [("a", "11"), ("b", "14")],
        # A chart's number is the same on every page of it.
        [("MRN 00123456", "x"), ("MRN 00123456", "y")],
        # Two documents' own numbers on one page.
        [("Page 3 of 9", "Page 12 of 40")],
        # A visit each day.
        [("Visit of 03/11/2025", "x"), ("Visit of 03/12/2025", "y")],
        [("See page 4/12/2025", "x")],
        [("a", "b")],
    ],
)
def test_a_number_that_may_be_something_else_is_not_the_page_s(pages):
    at = min(2, len(pages))
    assert read_places(paged(*pages), at).printed_page is None
    assert printed_pages(paged(*pages), at, at) == {}


def test_a_number_in_the_middle_of_the_page_is_not_looked_at():
    pdf = make_text_pdf([["x", *[" "] * 20, "as set out on page 9"]])
    assert read_places(pdf, 1).printed_page is None
    assert printed_pages(pdf, 1, 1) == {}


def test_a_run_of_pages_is_numbered_as_the_whole_record_is():
    pdf = paged(*((f"Exhibit {n}", f"SMITH {n:06d}") for n in range(1, 8)))
    whole = printed_pages(pdf, 1, 7)
    assert whole == {n: f"SMITH {n:06d}" for n in range(1, 8)}
    # The first and the last of a run are told by the pages beside them, outside it.
    assert {**printed_pages(pdf, 1, 3), **printed_pages(pdf, 4, 7)} == whole
    assert printed_pages(pdf, 7, 7) == {7: "SMITH 000007"}


def test_a_batch_longer_than_the_record_still_has_its_numbers(caplog):
    """The app asks for fifty pages at a time, whatever the record has."""
    pdf = paged(*((f"Words {n}.", f"SMITH {n:06}") for n in range(1, 4)))
    whole = {n: f"SMITH {n:06}" for n in range(1, 4)}
    assert printed_pages(pdf, 1, 50) == whole
    assert printed_pages(pdf, 3, 50) == {3: whole[3]}
    assert printed_pages(pdf, 1, 50, 60) == whole
    reading, _ = read_numbered_pages(pdf, 1, 50, False)
    assert {p.page_no: p.printed_page for p in reading.pages} == whole
    assert not caplog.records


def test_the_number_comes_with_the_page_as_it_s_read():
    pdf = paged(("a", "SMITH 000122"), ("b", "SMITH 000123"))
    reading, images = read_numbered_pages(pdf, 1, 2, True)
    plain, _ = read_pages(pdf, 1, 2, True)
    assert [p.printed_page for p in reading.pages] == ["SMITH 000122", "SMITH 000123"]
    assert [p.model_copy(update={"printed_page": None}) for p in reading.pages] == (
        plain.pages
    )
    assert set(images) == {1, 2}


def test_a_scan_stamped_with_a_production_number_has_it():
    stamps = PdfReader(
        io.BytesIO(paged(*((" ", f"SMITH {n:06d}") for n in (122, 123))))
    )
    scan = PdfReader(io.BytesIO(photo_pdf(Image.effect_noise((600, 800), 90))))
    writer = PdfWriter()
    for stamp in stamps.pages:
        page = writer.add_page(scan.pages[0])
        page.merge_page(stamp)
    out = io.BytesIO()
    writer.write(out)
    reading, _ = read_numbered_pages(out.getvalue(), 1, 2, False)
    assert [p.needs_ocr for p in reading.pages] == [True, True]
    assert [p.printed_page for p in reading.pages] == ["SMITH 000122", "SMITH 000123"]


@pytest.mark.parametrize(
    "error", [UnreadableRecord, ValueError, IndexError, UnicodeDecodeError]
)
def test_a_page_is_read_when_its_number_can_t_be(monkeypatch, caplog, error):
    def broken(*_args):
        if error is UnicodeDecodeError:
            raise UnicodeDecodeError("utf-16", b"Smith", 0, 1, "Smith")
        raise error("Smith")

    monkeypatch.setattr("spector_verify.places._printed", broken)
    reading, _ = read_numbered_pages(paged(("a", "Page 1 of 2")), 1, 1, False)
    assert reading.pages[0].printed_page is None
    assert "Page 1 of 2" in reading.pages[0].text
    # Its kind is logged, and nothing the record says.
    assert error.__name__ in caplog.text
    assert "Smith" not in caplog.text


def test_numbers_that_take_too_long_are_left_and_the_pages_are_read(monkeypatch):
    pdf = paged(*[("a", f"Page {n} of 6") for n in range(1, 7)])
    assert printed_pages(pdf, 1, 6, 60) == {n: str(n) for n in range(1, 7)}
    # Three pages in, the time is up: the third's number rests on the fourth, so it has none either.
    ticks = iter([0.0, 1.0, 2.0, 3.0, 99.0])
    monkeypatch.setattr("spector_verify.places.time.monotonic", lambda: next(ticks))
    assert printed_pages(pdf, 1, 6, 10) == {1: "1", 2: "2"}
    monkeypatch.undo()
    monkeypatch.setattr("spector_verify.places.NUMBERS_SECONDS", -1)
    reading, _ = read_numbered_pages(pdf, 1, 6, False)
    assert [p.printed_page for p in reading.pages] == [None] * 6
    assert [p.text for p in reading.pages] == [
        p.text for p in read_pages(pdf, 1, 6, False)[0].pages
    ]


def test_a_photo_has_no_number():
    photo = io.BytesIO()
    Image.new("L", (600, 800), 128).save(photo, "PNG")
    reading, _ = read_numbered_pages(photo.getvalue(), 1, 1, False)
    assert reading.pages[0].printed_page is None


def test_only_a_pdf_and_a_page_it_has():
    with pytest.raises(UnreadableRecord):
        read_places(b"\xff\xd8\xff not a pdf", 1)
    with pytest.raises(UnreadableRecord):
        read_places(make_text_pdf([NOTE]), 2)


# ───────────────────────────── the endpoint ─────────────────────────────


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SPECTOR_STORAGE_ORIGINS", STORAGE)
    monkeypatch.delenv("SPECTOR_VERIFY_KEY", raising=False)
    return TestClient(app_module.app)


def body(pdf: bytes, **over):
    return {
        "source_url": f"{STORAGE}/storage/v1/object/sign/evidence/f.pdf?token=t",
        "sha256": hashlib.sha256(pdf).hexdigest(),
        "page_no": 1,
        **over,
    }


def stored(monkeypatch, data: bytes) -> None:
    async def fake_fetch(url: str, max_bytes: int) -> bytes:
        return data

    monkeypatch.setattr(app_module, "fetch_record", fake_fetch)


def test_endpoint_says_where_a_page_s_words_stand(client, monkeypatch):
    pdf = make_text_pdf([NOTE])
    stored(monkeypatch, pdf)
    r = client.post("/v1/records/places", json=body(pdf))
    assert r.status_code == 200, r.text
    assert r.json() == read_places(pdf, 1).model_dump(mode="json")


def test_endpoint_refuses_another_file_another_place_and_a_page_it_has_not(
    client, monkeypatch
):
    pdf = make_text_pdf([NOTE])
    stored(monkeypatch, pdf + b"tampered")
    assert client.post("/v1/records/places", json=body(pdf)).status_code == 422
    stored(monkeypatch, pdf)
    assert (
        client.post("/v1/records/places", json=body(pdf, page_no=2)).status_code == 422
    )
    assert (
        client.post("/v1/records/places", json=body(pdf, page_no=0)).status_code == 422
    )
    elsewhere = body(pdf, source_url="https://evil.example/f.pdf")
    assert client.post("/v1/records/places", json=elsewhere).status_code == 400


def test_endpoint_needs_the_service_s_key(client, monkeypatch):
    pdf = make_text_pdf([NOTE])
    monkeypatch.setenv("SPECTOR_VERIFY_KEY", "k")
    assert client.post("/v1/records/places", json=body(pdf)).status_code == 401
