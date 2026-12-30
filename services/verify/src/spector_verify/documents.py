"""Text extraction from uploaded documents (PDF, Word, plain text).

Deterministic and text-layer only: a scanned PDF has no text to extract, and we say so instead of
guessing with OCR.
"""

from __future__ import annotations

import io
import zipfile
from collections.abc import Iterable
from typing import Any, Literal

from docx import Document
from docx.opc import phys_pkg as _phys_pkg
from lxml import etree
from pydantic import BaseModel, Field
from pypdf import PdfReader

MAX_UPLOAD_BYTES = 4 * 1024 * 1024
"""Vercel's request body cap is 4.5 MB; leave room for multipart framing."""

# Bomb guards. A real 4 MB brief clears all of these by a wide margin; a hostile file does not.
MAX_PDF_PAGES = 1000
"""Court briefs and opinions run to a few hundred pages; beyond this is not a brief."""

MAX_PDF_CHARS = 2_000_000
"""Matches the text the rest of the service accepts (MAX_TEXT_CHARS in app.py); more is refused."""

MAX_DOCX_ENTRIES = 1000
"""A Word file is a few dozen parts, a few hundred with many images or styles."""

MAX_DOCX_ENTRY_BYTES = 50 * 1024 * 1024
"""One non-XML part (an image, say), unpacked. Images are already compressed."""

MAX_DOCX_XML_BYTES = 10 * 1024 * 1024
"""One XML part, unpacked. These are parsed into memory and walked, so a small upload full of
repeated paragraphs costs real CPU and RAM (52 MB took over a minute). Word markup is about 5x
the text it carries, so 10 MiB holds a brief near the 2M-character cap below."""

MAX_DOCX_CHARS = MAX_PDF_CHARS
"""Same text cap as PDFs, enforced while the paragraphs are read."""

MAX_DOCX_TOTAL_BYTES = 100 * 1024 * 1024
"""All parts, unpacked. The upload is at most 4 MB, so this allows about 25x expansion."""

_CHUNK = 64 * 1024

NO_TEXT_LAYER = "This PDF has no text layer. Scanned documents aren't supported yet."

DocumentKind = Literal["pdf", "docx", "txt"]


class DocumentText(BaseModel):
    text: str
    pages: int | None
    kind: DocumentKind
    warnings: list[str] = Field(default_factory=list)
    """Plain-language notes for the user, e.g. pages that could not be read."""


class UnsupportedDocument(Exception):
    """The file type is not one we read (HTTP 415)."""


class UnreadableDocument(Exception):
    """The file is of a supported type but cannot be read, or has no text (HTTP 422)."""


_DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def detect_kind(filename: str | None, content_type: str | None) -> DocumentKind | None:
    name = (filename or "").lower()
    ctype = (content_type or "").split(";")[0].strip().lower()
    if name.endswith(".pdf") or ctype == "application/pdf":
        return "pdf"
    if name.endswith(".docx") or ctype == _DOCX_TYPE:
        return "docx"
    if name.endswith(".txt") or ctype == "text/plain":
        return "txt"
    return None


def _page_list(pages: list[int]) -> str:
    """[2, 3, 4, 7] -> "2–4 and 7"."""
    runs: list[str] = []
    i = 0
    while i < len(pages):
        j = i
        while j + 1 < len(pages) and pages[j + 1] == pages[j] + 1:
            j += 1
        runs.append(str(pages[i]) if i == j else f"{pages[i]}–{pages[j]}")
        i = j + 1
    if len(runs) == 1:
        return runs[0]
    return ", ".join(runs[:-1]) + " and " + runs[-1]


def _blank_pages_warning(blank: list[int]) -> str:
    if len(blank) == 1:
        return f"Page {blank[0]} has no text layer, so citations on it weren't checked."
    return (
        f"Pages {_page_list(blank)} have no text layer, "
        "so citations on them weren't checked."
    )


def _pdf_text(data: bytes) -> DocumentText:
    try:
        reader = PdfReader(io.BytesIO(data))
        page_texts: list[str] = []
        total = 0
        for n, page in enumerate(reader.pages):
            # Checked as we go, so a hostile file stops here instead of after the last page.
            if n >= MAX_PDF_PAGES:
                raise UnreadableDocument(
                    f"This PDF has more than {MAX_PDF_PAGES} pages, "
                    "which is more than we can read."
                )
            text = (page.extract_text() or "").strip()
            total += len(text)
            if total > MAX_PDF_CHARS:
                raise UnreadableDocument("This PDF has too much text to read.")
            page_texts.append(text)
    except UnreadableDocument:
        raise
    except Exception as e:
        raise UnreadableDocument("This PDF could not be read.") from e
    text = "\n\n".join(t for t in page_texts if t)
    if not text:
        raise UnreadableDocument(NO_TEXT_LAYER)
    blank = [n for n, t in enumerate(page_texts, start=1) if not t]
    warnings = [_blank_pages_warning(blank)] if blank else []
    return DocumentText(text=text, pages=len(page_texts), kind="pdf", warnings=warnings)


_W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def _w(tag: str) -> str:
    return f"{{{_W}}}{tag}"


_SKIPPED_NOTE_TYPES = {"separator", "continuationSeparator", "continuationNotice"}


_SKIPPED_SUBTREES = (_w("del"), _w("moveFrom"))
_FALLBACK_SUFFIX = "}Fallback"


def _is_skipped(el: etree._Element) -> bool:
    tag = el.tag
    return tag in _SKIPPED_SUBTREES or (
        isinstance(tag, str) and tag.endswith(_FALLBACK_SUFFIX)
    )


def _paragraph(p: etree._Element) -> tuple[str, list[str]]:
    """Text of one paragraph and the note ids it references, in order.

    Tracked insertions count; tracked deletions and moved-away text do not. One walk of the
    paragraph's tree that does not enter skipped subtrees, so cost is the element count no
    matter how deeply the markup nests.
    """
    out: list[str] = []
    refs: list[str] = []
    # A paragraph that itself sits inside a skipped subtree contributes nothing.
    if any(_is_skipped(a) for a in p.iterancestors()):
        return "", refs
    stack = [p]
    while stack:
        el = stack.pop()
        if _is_skipped(el):
            continue
        # mc:AlternateContent carries each text box twice (Choice and Fallback); _is_skipped
        # drops the Fallback copy, and w:del / w:moveFrom are tracked deletions.
        if el.tag == _w("t") and el.text:
            out.append(el.text)
        elif el.tag == _w("tab"):
            out.append("\t")
        elif el.tag in (_w("br"), _w("cr")):
            out.append(" ")
        elif el.tag in (_w("footnoteReference"), _w("endnoteReference")):
            ref = el.get(_w("id"))
            if ref is not None:
                refs.append(f"{'f' if el.tag == _w('footnoteReference') else 'e'}{ref}")
        stack.extend(reversed(el))
    return "".join(out), refs


def _blocks(container: etree._Element, notes: dict[str, str], out: list[str]) -> None:
    """Append paragraph text in document order: paragraphs, table cells, then notes they cite."""
    for child in container:
        if child.tag == _w("p"):
            text, refs = _paragraph(child)
            if text.strip():
                out.append(text)
            out.extend(notes[r] for r in refs if r in notes)
        elif child.tag == _w("tbl"):
            for row in child.iterchildren(_w("tr")):
                for cell in row.iterchildren(_w("tc")):
                    _blocks(cell, notes, out)
        elif child.tag == _w("sdt"):
            content = child.find(_w("sdtContent"))
            if content is not None:
                _blocks(content, notes, out)
        elif child.tag in (_w("ins"), _w("moveTo")):
            _blocks(child, notes, out)


def _notes(doc: Document, rel_suffix: str, prefix: str, tag: str) -> dict[str, str]:
    """Map "<prefix><id>" to the text of each real footnote/endnote."""
    notes: dict[str, str] = {}
    parser = etree.XMLParser(resolve_entities=False, no_network=True)
    for rel in doc.part.rels.values():
        if rel.is_external or not rel.reltype.endswith(rel_suffix):
            continue
        root = etree.fromstring(rel.target_part.blob, parser)
        for note in root.iterchildren(_w(tag)):
            if note.get(_w("type")) in _SKIPPED_NOTE_TYPES:
                continue
            lines: list[str] = []
            _blocks(note, {}, lines)
            nid = note.get(_w("id"))
            if nid is not None and lines:
                notes[f"{prefix}{nid}"] = " ".join(line.strip() for line in lines)
    return notes


_DOCX_TOO_LARGE = "This Word file is too large to read once unpacked."


def _is_xml_part(name: str) -> bool:
    return name.endswith((".xml", ".rels"))


def _entry_cap(name: str) -> int:
    return MAX_DOCX_XML_BYTES if _is_xml_part(name) else MAX_DOCX_ENTRY_BYTES


class _BoundedZipFile(zipfile.ZipFile):
    """A ZipFile whose reads stop the moment a size cap is passed.

    python-docx reads each part it needs through ZipFile.read, so this enforces the caps on
    the bytes actually produced (declared sizes can lie), only for parts that are read, in
    the one decompression the parser does anyway.
    """

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._unpacked = 0

    def read(self, name: str | zipfile.ZipInfo, pwd: bytes | None = None) -> bytes:
        info = name if isinstance(name, zipfile.ZipInfo) else self.getinfo(name)
        cap = _entry_cap(info.filename)
        out = bytearray()
        with self.open(info, "r", pwd) as f:
            while chunk := f.read(_CHUNK):
                out += chunk
                self._unpacked += len(chunk)
                if len(out) > cap or self._unpacked > MAX_DOCX_TOTAL_BYTES:
                    raise UnreadableDocument(_DOCX_TOO_LARGE)
        return bytes(out)


# python-docx opens the package with the ZipFile name in its own module; point it at ours.
_phys_pkg.ZipFile = _BoundedZipFile  # type: ignore[misc]


def _check_docx_zip(data: bytes) -> None:
    """Refuse a zip bomb from the declared sizes, before python-docx unpacks anything."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            infos = zf.infolist()
            if len(infos) > MAX_DOCX_ENTRIES:
                raise UnreadableDocument("This Word file has too many parts to read.")
            if (
                any(i.file_size > _entry_cap(i.filename) for i in infos)
                or sum(i.file_size for i in infos) > MAX_DOCX_TOTAL_BYTES
            ):
                raise UnreadableDocument(_DOCX_TOO_LARGE)
    except UnreadableDocument:
        raise
    except Exception as e:
        raise UnreadableDocument("This Word file could not be read.") from e


class _CappedLines(list[str]):
    """Collected paragraph text that refuses to grow past the character cap."""

    def __init__(self) -> None:
        super().__init__()
        self._chars = 0

    def append(self, line: str) -> None:
        self._chars += len(line)
        if self._chars > MAX_DOCX_CHARS:
            raise UnreadableDocument("This Word file has too much text to read.")
        super().append(line)

    def extend(self, lines: Iterable[str]) -> None:
        for line in lines:
            self.append(line)


def _docx_text(data: bytes) -> DocumentText:
    _check_docx_zip(data)
    try:
        doc = Document(io.BytesIO(data))
        notes = _notes(doc, "/footnotes", "f", "footnote") | _notes(
            doc, "/endnotes", "e", "endnote"
        )
        lines = _CappedLines()
        _blocks(doc.element.body, notes, lines)
    except UnreadableDocument:
        raise
    except Exception as e:
        raise UnreadableDocument("This Word file could not be read.") from e
    text = "\n".join(lines)
    if not text.strip():
        raise UnreadableDocument("This document has no text.")
    return DocumentText(text=text, pages=None, kind="docx")


def _utf16_encoding(data: bytes) -> str | None:
    """The UTF-16 a text file is in, from its mark, or from the empty byte beside each plain letter."""
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return "utf-16"
    if len(data) % 2 or b"\x00" not in data:
        return None
    first, second = data[::2].count(0), data[1::2].count(0)
    return "utf-16-le" if second > first else "utf-16-be"


def _txt_text(data: bytes) -> DocumentText:
    unreadable = UnreadableDocument("This text file could not be read.")
    if encoding := _utf16_encoding(data):
        try:
            text = data.decode(encoding)
        except UnicodeDecodeError as e:
            raise unreadable from e
    else:
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = data.decode("cp1252", errors="replace")
    # An empty byte is never text. Read as if it were, a brief's citations would be missed without a word.
    if "\x00" in text:
        raise unreadable
    if not text.strip():
        raise UnreadableDocument("This document has no text.")
    return DocumentText(text=text, pages=None, kind="txt")


def require_supported(filename: str | None, content_type: str | None) -> DocumentKind:
    kind = detect_kind(filename, content_type)
    if kind is None:
        raise UnsupportedDocument("Upload a PDF, Word or text file.")
    return kind


def extract_document_text(
    filename: str | None, content_type: str | None, data: bytes
) -> DocumentText:
    kind = detect_kind(filename, content_type)
    if kind == "pdf":
        return _pdf_text(data)
    if kind == "docx":
        return _docx_text(data)
    if kind == "txt":
        return _txt_text(data)
    raise UnsupportedDocument("Upload a PDF, Word or text file.")
