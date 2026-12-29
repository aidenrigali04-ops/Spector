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
from spector_verify.places import SIDE, PagePlaces, read_places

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
    # All of it: nothing but the hyphen at the line's end is outside them.
    dark = left_over.point(lambda v: 255 if v < 100 else 0).getbbox()
    assert dark is None or (dark[2] - dark[0]) * (dark[3] - dark[1]) < 200


def test_the_places_are_in_the_text_as_the_page_s_first_reading_kept_it():
    pdf = make_text_pdf([NOTE])
    places = read_places(pdf, 1)
    assert places.text == read_pages(pdf, 1, 1)[0].pages[0].text
    assert said(places) == (
        "Patient seen for the left elbow on 03/12/2025. The daily medica\u00ad tion was changed at once."
    ).split(" ")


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
    assert read_places(pdf, min(2, len(pages))).printed_page == printed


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
    assert read_places(paged(*pages), min(2, len(pages))).printed_page is None


def test_a_number_in_the_middle_of_the_page_is_not_looked_at():
    pdf = make_text_pdf([["x", *[" "] * 20, "as set out on page 9"]])
    assert read_places(pdf, 1).printed_page is None


def test_only_a_pdf_and_a_page_it_has():
    with pytest.raises(UnreadableRecord):
        read_places(b"\xff\xd8\xff not a pdf", 1)
    with pytest.raises(UnreadableRecord):
        read_places(make_text_pdf([NOTE]), 2)
