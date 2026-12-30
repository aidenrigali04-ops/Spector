import pytest
from conftest import make_docx_xml, make_text_pdf
from fastapi.testclient import TestClient

from spector_verify.app import app
from spector_verify.extract import extract_citations

client = TestClient(app)

SCANNED_DETAIL = "This PDF has no text layer. Scanned documents aren't supported yet."


def _upload(name: str, data: bytes, content_type: str):
    return client.post("/v1/documents/text", files={"file": (name, data, content_type)})


def test_pdf_text_extracted(brief_pdf):
    r = _upload("brief.pdf", brief_pdf, "application/pdf")
    assert r.status_code == 200
    body = r.json()
    assert body["kind"] == "pdf"
    assert body["pages"] == 2
    assert "Brown v. Board of Education, 347 U.S. 483 (1954)." in body["text"]
    assert "inherently unequal" in body["text"]


def test_docx_text_extracted(brief_docx):
    r = _upload(
        "brief.docx",
        brief_docx,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert r.status_code == 200
    body = r.json()
    assert body["kind"] == "docx"
    assert body["pages"] is None
    assert "Brown v. Board of Education" in body["text"]
    assert "Table cell text" in body["text"]


def test_txt_text_extracted():
    r = _upload("brief.txt", "Plain “text” brief.".encode(), "text/plain")
    assert r.status_code == 200
    assert r.json() == {
        "text": "Plain “text” brief.",
        "pages": None,
        "kind": "txt",
        "warnings": [],
    }


@pytest.mark.parametrize("encoding", ["utf-16", "utf-16-le", "utf-16-be"])
def test_utf16_text_is_read_with_or_without_its_mark(encoding):
    brief = "Brown v. Board of Education, 347 U.S. 483 (1954). “Separate” isn’t equal."
    r = _upload("brief.txt", brief.encode(encoding), "text/plain")
    assert r.status_code == 200
    assert r.json()["text"] == brief


def test_windows_text_is_still_read():
    r = _upload("brief.txt", "Plain “text” brief § 2.".encode("cp1252"), "text/plain")
    assert r.json()["text"] == "Plain “text” brief § 2."


def test_a_file_that_is_not_text_is_refused():
    r = _upload("brief.txt", b"a\x00\x00\x00\xff\x00\x01\x00\x00", "text/plain")
    assert r.status_code == 422


def test_scanned_pdf_is_422_with_message(scanned_pdf):
    r = _upload("scan.pdf", scanned_pdf, "application/pdf")
    assert r.status_code == 422
    assert r.json() == {"detail": SCANNED_DETAIL}


def test_unsupported_type_is_415():
    r = _upload("brief.png", b"\x89PNG\r\n", "image/png")
    assert r.status_code == 415


def test_corrupt_pdf_is_422_not_500():
    r = _upload("brief.pdf", b"not a pdf at all", "application/pdf")
    assert r.status_code == 422


def test_corrupt_docx_is_422_not_500():
    r = _upload("brief.docx", b"not a zip", "application/octet-stream")
    assert r.status_code == 422


def test_over_4mb_is_413():
    r = _upload("big.txt", b"a" * (4 * 1024 * 1024 + 1), "text/plain")
    assert r.status_code == 413


def test_exactly_4mb_is_accepted():
    r = _upload("ok.txt", b"a" * (4 * 1024 * 1024), "text/plain")
    assert r.status_code == 200


def test_internal_key_is_enforced(monkeypatch):
    monkeypatch.setenv("SPECTOR_VERIFY_KEY", "s3cret")
    r = _upload("brief.txt", b"hello", "text/plain")
    assert r.status_code == 401


DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def _docx_text(data: bytes) -> str:
    r = _upload("brief.docx", data, DOCX_TYPE)
    assert r.status_code == 200, r.text
    return r.json()["text"]


def _p(text: str) -> str:
    return f"<w:p><w:r><w:t>{text}</w:t></w:r></w:p>"


# ---- wrapped citations ----


def test_citation_wrapped_across_lines_is_found():
    pdf = make_text_pdf(
        [["See Brown v. Board of Education, 347 U.S.", "483, 495 (1954). Id. at 495."]]
    )
    text = _upload("b.pdf", pdf, "application/pdf").json()["text"]
    cites = extract_citations(text)
    assert [c.type for c in cites] == ["case", "id"]
    case = cites[0]
    assert (case.volume, case.reporter, case.page) == ("347", "U.S.", "483")
    assert " ".join(text[case.span.start : case.span.end].split()) == "347 U.S. 483"
    assert text[case.full_span.start : case.full_span.end] == case.full_text
    assert case.full_text.startswith("Brown v. Board of Education")
    assert cites[1].resolves_to == case.id


def test_citation_wrapped_across_a_page_break_is_found():
    pdf = make_text_pdf(
        ["See Brown v. Board of Education, 347 U.S.", "483, 495 (1954). Id. at 495."]
    )
    text = _upload("b.pdf", pdf, "application/pdf").json()["text"]
    cites = extract_citations(text)
    assert [c.type for c in cites] == ["case", "id"]
    assert " ".join(text[cites[0].span.start : cites[0].span.end].split()) == (
        "347 U.S. 483"
    )
    assert cites[1].resolves_to == cites[0].id


# ---- docx structure ----


def test_docx_footnote_citation_follows_its_paragraph():
    body = (
        _p("First paragraph.")
        + '<w:p><w:r><w:t>Second paragraph.</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>'
        + _p("Third paragraph.")
    )
    notes = (
        '<w:footnote w:type="separator" w:id="0"><w:p><w:r><w:t>SEPARATOR</w:t></w:r></w:p></w:footnote>'
        '<w:footnote w:type="continuationSeparator" w:id="1"><w:p><w:r><w:t>CONTINUATION</w:t></w:r></w:p></w:footnote>'
        '<w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> See Brown v. Board of Education, 347 U.S. 483 (1954).</w:t></w:r></w:p></w:footnote>'
        '<w:footnote w:id="3"><w:p><w:r><w:t>Unreferenced note.</w:t></w:r></w:p></w:footnote>'
    )
    text = _docx_text(make_docx_xml(body, notes))
    lines = text.split("\n")
    assert lines[:3] == [
        "First paragraph.",
        "Second paragraph.",
        "See Brown v. Board of Education, 347 U.S. 483 (1954).",
    ]
    assert lines[3] == "Third paragraph."
    assert "SEPARATOR" not in text and "CONTINUATION" not in text
    assert "Unreferenced" not in text
    assert [c.type for c in extract_citations(text)] == ["case"]


def test_docx_table_stays_in_the_middle_and_merged_cells_are_not_duplicated():
    body = (
        _p("Before.")
        + "<w:tbl><w:tr>"
        + '<w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>Merged cell</w:t></w:r></w:p></w:tc>'
        + "</w:tr><w:tr>"
        + '<w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>Tall cell</w:t></w:r></w:p></w:tc>'
        + "<w:tc><w:p><w:r><w:t>Right</w:t></w:r></w:p></w:tc>"
        + "</w:tr><w:tr>"
        + "<w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc>"
        + "<w:tc><w:p><w:r><w:t>Right two</w:t></w:r></w:p></w:tc>"
        + "</w:tr></w:tbl>"
        + _p("After.")
    )
    text = _docx_text(make_docx_xml(body))
    assert text.split("\n") == [
        "Before.",
        "Merged cell",
        "Tall cell",
        "Right",
        "Right two",
        "After.",
    ]


def test_docx_tracked_insertion_kept_and_deletion_dropped():
    body = (
        '<w:p><w:r><w:t xml:space="preserve">Kept </w:t></w:r>'
        '<w:ins w:id="1" w:author="a"><w:r><w:t xml:space="preserve">inserted </w:t></w:r></w:ins>'
        '<w:del w:id="2" w:author="a"><w:r><w:delText xml:space="preserve">deleted </w:delText></w:r></w:del>'
        "<w:r><w:t>end.</w:t></w:r></w:p>"
    )
    text = _docx_text(make_docx_xml(body))
    assert text == "Kept inserted end."


def test_docx_with_python_docx_still_reads_paragraphs_in_order(brief_docx):
    text = _docx_text(brief_docx)
    assert text.split("\n") == [
        "Brown v. Board of Education, 347 U.S. 483 (1954).",
        "Separate educational facilities are inherently unequal.",
        "Table cell text",
    ]


# ---- blank PDF pages ----


def test_blank_pdf_page_warns_and_keeps_other_pages():
    pdf = make_text_pdf(["Brown v. Board of Education, 347 U.S. 483 (1954).", ""])
    r = _upload("b.pdf", pdf, "application/pdf")
    assert r.status_code == 200
    body = r.json()
    assert "Brown v. Board" in body["text"]
    assert body["pages"] == 2
    assert body["warnings"] == [
        "Page 2 has no text layer, so citations on it weren't checked."
    ]


def test_blank_pages_are_collapsed_in_one_warning():
    pages: list[str | list[str]] = [f"Text {n}" for n in range(1, 9)]
    for blank in (2, 3, 4, 7):
        pages[blank - 1] = ""
    r = _upload("b.pdf", make_text_pdf(pages), "application/pdf")
    assert r.json()["warnings"] == [
        "Pages 2–4 and 7 have no text layer, so citations on them weren't checked."
    ]


def test_fully_text_pdf_has_no_warnings(brief_pdf):
    assert _upload("b.pdf", brief_pdf, "application/pdf").json()["warnings"] == []
