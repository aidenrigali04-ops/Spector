"""Fixtures are generated at test time so no binaries are committed."""

from __future__ import annotations

import io

import pytest
from docx import Document
from pypdf import PdfWriter


def make_text_pdf(pages: list[str | list[str]]) -> bytes:
    """A minimal valid PDF; each page is one line of Helvetica text, or a list of lines.

    An empty string makes a page with no text (like a scan)."""
    objects: list[bytes] = []
    n = len(pages)
    # 1 catalog, 2 pages, 3 font, then (page, content) pairs.
    kids = " ".join(f"{4 + 2 * i} 0 R" for i in range(n))
    objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    objects.append(f"<< /Type /Pages /Kids [{kids}] /Count {n} >>".encode())
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    for i, text in enumerate(pages):
        content_id = 5 + 2 * i
        lines = [text] if isinstance(text, str) else text
        shows = []
        for line in lines:
            escaped = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            shows.append(f"({escaped}) Tj 0 -16 Td")
        stream = f"BT /F1 12 Tf 72 720 Td {' '.join(shows)} ET".encode()
        objects.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Contents {content_id} 0 R /Resources << /Font << /F1 3 0 R >> >> >>".encode()
        )
        objects.append(
            f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"\nendstream"
        )
    out = bytearray(b"%PDF-1.4\n")
    offsets: list[int] = []
    for i, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n".encode()
    out += b"0000000000 65535 f \n"
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    ).encode()
    return bytes(out)


@pytest.fixture
def brief_pdf() -> bytes:
    return make_text_pdf(
        [
            "Brown v. Board of Education, 347 U.S. 483 (1954).",
            "Separate educational facilities are inherently unequal.",
        ]
    )


@pytest.fixture
def scanned_pdf() -> bytes:
    """Pages with no text layer, like a scan."""
    writer = PdfWriter()
    writer.add_blank_page(width=612, height=792)
    writer.add_blank_page(width=612, height=792)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


@pytest.fixture
def brief_docx() -> bytes:
    doc = Document()
    doc.add_paragraph("Brown v. Board of Education, 347 U.S. 483 (1954).")
    doc.add_paragraph("Separate educational facilities are inherently unequal.")
    table = doc.add_table(rows=1, cols=1)
    table.rows[0].cells[0].text = "Table cell text"
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def make_docx_xml(body: str, footnotes: str | None = None) -> bytes:
    """A minimal .docx built from raw WordprocessingML, for notes and tracked changes."""
    import zipfile

    ct = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        + (
            '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>'
            if footnotes
            else ""
        )
        + "</Types>"
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
        "</Relationships>"
    )
    doc_rels = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + (
            '<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>'
            if footnotes
            else ""
        )
        + "</Relationships>"
    )
    document = (
        f'<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="{W_NS}">'
        f"<w:body>{body}</w:body></w:document>"
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("[Content_Types].xml", ct)
        z.writestr("_rels/.rels", rels)
        z.writestr("word/document.xml", document)
        z.writestr("word/_rels/document.xml.rels", doc_rels)
        if footnotes:
            z.writestr(
                "word/footnotes.xml",
                f'<?xml version="1.0" encoding="UTF-8"?><w:footnotes xmlns:w="{W_NS}">{footnotes}</w:footnotes>',
            )
    return buf.getvalue()


# ---- helpers for the isolation tests; module-level so a worker process can import them ----


def slow_parse(*_args: object, **_kwargs: object) -> None:
    """Stands in for a parse that never finishes."""
    import time

    time.sleep(60)


def record_pid_then_sleep(path: str) -> None:
    """Writes its own pid, then hangs, so a test can check the worker was really stopped."""
    import os
    import time

    with open(path, "w") as f:
        f.write(str(os.getpid()))
    time.sleep(60)


def return_pid() -> int:
    import os

    return os.getpid()


def raise_memory_error() -> None:
    raise MemoryError


def allocate(n_bytes: int) -> int:
    """Hold `n_bytes` of zeroed memory; past the worker's address-space cap this raises MemoryError."""
    return len(bytearray(n_bytes))
