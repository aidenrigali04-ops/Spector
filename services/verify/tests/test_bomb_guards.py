"""Hostile files are refused with a client error before they are expanded."""

from __future__ import annotations

import io
import struct
import zipfile

import pytest
from conftest import make_docx_xml, make_text_pdf
from fastapi.testclient import TestClient

from spector_verify import documents
from spector_verify.app import app
from spector_verify.documents import UnreadableDocument, extract_document_text

client = TestClient(app)
DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def _upload(name: str, data: bytes, content_type: str):
    return client.post("/v1/documents/text", files={"file": (name, data, content_type)})


def _read_docx(data: bytes) -> str:
    """Parses in this process, so a monkeypatched limit applies."""
    return extract_document_text("b.docx", DOCX_TYPE, data).text


def _zip_with(entries: dict[str, bytes], compression=zipfile.ZIP_DEFLATED) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression) as z:
        for name, data in entries.items():
            z.writestr(name, data)
    return buf.getvalue()


def _with_declared_size(data: bytes, fake_size: int) -> bytes:
    """Rewrites every declared uncompressed size (local and central headers)."""
    out = bytearray(data)
    for sig, offset in ((b"PK\x03\x04", 22), (b"PK\x01\x02", 24)):
        i = out.find(sig)
        while i != -1:
            struct.pack_into("<I", out, i + offset, fake_size)
            i = out.find(sig, i + 4)
    return bytes(out)


def _good_docx_with(extra: dict[str, bytes]) -> bytes:
    base = make_docx_xml("<w:p><w:r><w:t>Hello.</w:t></w:r></w:p>")
    with zipfile.ZipFile(io.BytesIO(base)) as z:
        entries = {n: z.read(n) for n in z.namelist()}
    return _zip_with(entries | extra)


# ---- Word ----


def test_a_normal_brief_clears_every_docx_limit(brief_docx):
    assert _upload("b.docx", brief_docx, DOCX_TYPE).status_code == 200


def test_docx_with_a_huge_declared_total_size_is_refused_before_extraction(monkeypatch):
    lying = _with_declared_size(_good_docx_with({}), documents.MAX_DOCX_ENTRY_BYTES)
    # Each entry is within the per-entry cap, but the sum is not.
    monkeypatch.setattr(documents, "MAX_DOCX_TOTAL_BYTES", 1000)
    monkeypatch.setattr(
        documents, "Document", lambda *_: pytest.fail("must not be parsed")
    )
    with pytest.raises(UnreadableDocument, match="too large"):
        _read_docx(lying)


def test_docx_with_one_huge_declared_entry_is_422_end_to_end():
    lying = _with_declared_size(_good_docx_with({}), 0xFFFFFFFE)
    r = _upload("b.docx", lying, DOCX_TYPE)
    assert r.status_code == 422
    assert "too large" in r.json()["detail"]


def test_docx_with_too_many_entries_is_422_end_to_end():
    data = _good_docx_with(
        {f"word/media/{n}.bin": b"x" for n in range(documents.MAX_DOCX_ENTRIES)}
    )
    r = _upload("b.docx", data, DOCX_TYPE)
    assert r.status_code == 422
    assert "too many parts" in r.json()["detail"]


def test_docx_entry_that_really_expands_past_the_cap_is_422_end_to_end():
    """A real zip bomb in miniature: small upload, honest header, expands past the cap."""
    size = documents.MAX_DOCX_ENTRY_BYTES + 1
    data = _good_docx_with({"word/media/bomb.bin": b"\0" * size})
    assert len(data) < 200_000
    r = _upload("b.docx", data, DOCX_TYPE)
    assert r.status_code == 422
    assert "too large" in r.json()["detail"]


def test_docx_total_that_really_expands_past_the_cap_is_refused(monkeypatch):
    monkeypatch.setattr(documents, "MAX_DOCX_TOTAL_BYTES", 400_000)
    data = _good_docx_with({f"word/media/{n}.bin": b"\0" * 150_000 for n in range(5)})
    monkeypatch.setattr(
        documents, "Document", lambda *_: pytest.fail("must not be parsed")
    )
    with pytest.raises(UnreadableDocument, match="too large"):
        _read_docx(data)


def test_docx_whose_header_understates_its_size_is_refused_not_a_crash(monkeypatch):
    """Declared sizes can lie low; the reader must still end in a clean client error."""
    data = _with_declared_size(_good_docx_with({"word/x.bin": b"\0" * 2_000_000}), 10)
    with pytest.raises(UnreadableDocument):
        _read_docx(data)
    assert _upload("b.docx", data, DOCX_TYPE).status_code == 422


def test_bounded_reader_stops_while_decompressing(monkeypatch):
    """The cap is enforced on bytes actually produced, not only on the header."""
    produced = 0

    class Fake:
        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def read(self, n: int) -> bytes:
            nonlocal produced
            produced += n
            assert produced < 10_000_000, "kept decompressing past the cap"
            return b"\0" * n

    zf = documents._BoundedZipFile(io.BytesIO(_good_docx_with({})))
    monkeypatch.setattr(zf, "open", lambda *_a, **_k: Fake())
    monkeypatch.setattr(documents, "MAX_DOCX_XML_BYTES", 200_000)
    with pytest.raises(UnreadableDocument, match="too large"):
        zf.read("word/document.xml")
    assert produced <= 200_000 + documents._CHUNK


def test_xml_parts_have_a_much_lower_cap_than_the_rest():
    assert documents.MAX_DOCX_XML_BYTES <= 10 * 1024 * 1024
    assert documents.MAX_DOCX_XML_BYTES < documents.MAX_DOCX_ENTRY_BYTES


def _repeated_paragraph_docx(paragraphs: int) -> bytes:
    """Compressed, like a real attack; make_docx_xml stores its parts uncompressed."""
    base = make_docx_xml("<w:p><w:r><w:t>a</w:t></w:r></w:p>" * paragraphs)
    with zipfile.ZipFile(io.BytesIO(base)) as z:
        return _zip_with({n: z.read(n) for n in z.namelist()})


def test_a_docx_whose_xml_part_is_over_the_xml_cap_is_422_end_to_end():
    """The reported attack: tiny upload, one huge XML part of repeated paragraphs."""
    paragraphs = documents.MAX_DOCX_XML_BYTES // 30 + 1000
    data = _repeated_paragraph_docx(paragraphs)
    assert len(data) < 1_000_000
    r = _upload("b.docx", data, DOCX_TYPE)
    assert r.status_code == 422
    assert "too large" in r.json()["detail"]


def test_docx_text_cap_is_enforced_while_reading(monkeypatch):
    monkeypatch.setattr(documents, "MAX_DOCX_CHARS", 1000)
    calls = 0
    real = documents._paragraph

    def counting(p):
        nonlocal calls
        calls += 1
        return real(p)

    monkeypatch.setattr(documents, "_paragraph", counting)
    with pytest.raises(UnreadableDocument, match="too much text"):
        _read_docx(_repeated_paragraph_docx(20_000))
    assert calls < 2000


def test_docx_text_cap_matches_the_pdf_cap():
    assert documents.MAX_DOCX_CHARS == documents.MAX_PDF_CHARS


def test_a_bad_checksum_in_a_part_the_parser_never_opens_still_reads():
    """Only parts the parser reads are decompressed, so an unrelated broken part is ignored."""
    buf = io.BytesIO()
    base = _good_docx_with({})
    with zipfile.ZipFile(io.BytesIO(base)) as src, zipfile.ZipFile(buf, "w") as z:
        for n in src.namelist():
            z.writestr(n, src.read(n))
        z.writestr("customXml/orphan.bin", b"ORPHANDATA", zipfile.ZIP_STORED)
    data = bytearray(buf.getvalue())
    data[data.index(b"ORPHANDATA")] ^= 0xFF  # stored bytes no longer match the CRC
    assert _read_docx(bytes(data)) == "Hello."


def test_the_checks_do_not_change_the_text_of_a_good_file(brief_docx):
    text = _read_docx(brief_docx)
    assert text.split("\n")[0] == "Brown v. Board of Education, 347 U.S. 483 (1954)."


def test_the_read_time_cap_stops_a_bomb_through_the_real_docx_path(monkeypatch):
    """With the declared-size check switched off, only the cap applied while python-docx reads
    can stop a part that really expands past the limit.

    (zipfile itself stops an *understated* header with a CRC error, so a lie that low cannot
    get past it; this covers the case where the header is honest but the check was skipped.)
    """
    monkeypatch.setattr(documents, "_check_docx_zip", lambda _data: None)
    monkeypatch.setattr(documents, "MAX_DOCX_XML_BYTES", 100_000)
    data = _good_docx_with({"word/styles.xml": b"<s>" + b" " * 2_000_000 + b"</s>"})
    with pytest.raises(UnreadableDocument, match="too large"):
        documents._BoundedZipFile(io.BytesIO(data)).read("word/styles.xml")
    big_doc = make_docx_xml("<w:p><w:r><w:t>a</w:t></w:r></w:p>" * 10_000)
    with zipfile.ZipFile(io.BytesIO(big_doc)) as z:
        compressed = _zip_with({n: z.read(n) for n in z.namelist()})
    with pytest.raises(UnreadableDocument, match="too large"):
        _read_docx(compressed)


def test_a_normal_docx_is_read_through_the_swapped_zip_class(monkeypatch, brief_docx):
    assert documents._phys_pkg.ZipFile is documents._BoundedZipFile
    reads: list[str] = []
    real = documents._BoundedZipFile.read

    def spy(self, name, pwd=None):
        reads.append(str(name))
        return real(self, name, pwd)

    monkeypatch.setattr(documents._BoundedZipFile, "read", spy)
    assert "Brown v. Board of Education" in _read_docx(brief_docx)
    assert "word/document.xml" in reads


# ---- paragraph walk ----


def _nested_runs_docx(depth: int, runs: int) -> bytes:
    body = (
        "<w:p>"
        + '<w:ins w:id="1" w:author="a">' * depth
        + "<w:r><w:t>a</w:t></w:r>" * runs
        + "</w:ins>" * depth
        + "</w:p>"
    )
    with zipfile.ZipFile(io.BytesIO(make_docx_xml(body))) as z:
        return _zip_with({n: z.read(n) for n in z.namelist()})


def test_deeply_nested_tracked_insertions_are_read_in_linear_time():
    """One paragraph, 240 nested insertions, thousands of runs: cost must not multiply."""
    import time

    data = _nested_runs_docx(depth=240, runs=5000)
    started = time.monotonic()
    text = _read_docx(data)
    assert time.monotonic() - started < 1.5
    assert text == "a" * 5000


def test_deleted_and_moved_text_is_excluded_at_any_depth():
    wrap = '<w:ins w:id="1" w:author="a">'
    depth = 40
    inner = (
        "<w:r><w:t>keep1 </w:t></w:r>"
        '<w:del w:id="2" w:author="a"><w:r><w:t>gone-del </w:t></w:r></w:del>'
        '<w:moveFrom w:id="3" w:author="a"><w:r><w:t>gone-move </w:t></w:r></w:moveFrom>'
        '<w:moveTo w:id="4" w:author="a"><w:r><w:t>keep2 </w:t></w:r></w:moveTo>'
        '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'
        "<mc:Choice><w:r><w:t>keep3 </w:t></w:r></mc:Choice>"
        "<mc:Fallback><w:r><w:t>gone-fallback </w:t></w:r></mc:Fallback>"
        "</mc:AlternateContent>"
        '<w:del w:id="5" w:author="a">'
        + wrap * depth
        + "<w:r><w:t>gone-deep </w:t></w:r>"
        + "</w:ins>" * depth
        + "</w:del>"
        + "<w:r><w:t>end</w:t></w:r>"
    )
    body = "<w:p>" + wrap * depth + inner + "</w:ins>" * depth + "</w:p>"
    text = _docx_from_body(body)
    assert text == "keep1 keep2 keep3 end"


def _docx_from_body(body: str) -> str:
    return _read_docx(make_docx_xml(body))


# ---- PDF ----


def test_pdf_with_too_many_pages_is_refused(monkeypatch):
    monkeypatch.setattr(documents, "MAX_PDF_PAGES", 5)
    pdf = make_text_pdf([f"Page {n}" for n in range(8)])
    with pytest.raises(UnreadableDocument, match="more than 5 pages"):
        extract_document_text("b.pdf", "application/pdf", pdf)


def test_pdf_stops_reading_when_the_text_cap_is_hit(monkeypatch):
    monkeypatch.setattr(documents, "MAX_PDF_CHARS", 100)
    seen: list[int] = []
    real = documents.PdfReader

    class Counting:
        def __init__(self, *a, **k):
            self._r = real(*a, **k)

        @property
        def pages(self):
            for n, page in enumerate(self._r.pages):
                seen.append(n)
                yield page

    monkeypatch.setattr(documents, "PdfReader", Counting)
    pdf = make_text_pdf(["x" * 60 for _ in range(50)])
    with pytest.raises(UnreadableDocument, match="too much text"):
        extract_document_text("b.pdf", "application/pdf", pdf)
    assert len(seen) < 10


def test_a_normal_pdf_is_unchanged_by_the_caps(brief_pdf):
    body = _upload("b.pdf", brief_pdf, "application/pdf").json()
    assert body["pages"] == 2 and body["kind"] == "pdf"
