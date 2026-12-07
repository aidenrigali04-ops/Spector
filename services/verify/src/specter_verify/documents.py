"""Text extraction from uploaded documents (PDF, Word, plain text).

Deterministic and text-layer only: a scanned PDF has no text to extract, and we say so instead of
guessing with OCR.
"""

from __future__ import annotations

import io
from typing import Literal

from docx import Document
from lxml import etree
from pydantic import BaseModel, Field
from pypdf import PdfReader

MAX_UPLOAD_BYTES = 4 * 1024 * 1024
"""Vercel's request body cap is 4.5 MB; leave room for multipart framing."""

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
        page_texts = [(page.extract_text() or "").strip() for page in reader.pages]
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


def _paragraph(p: etree._Element) -> tuple[str, list[str]]:
    """Text of one paragraph and the note ids it references, in order.

    Tracked insertions count; tracked deletions and moved-away text do not.
    """
    out: list[str] = []
    refs: list[str] = []
    for el in p.iter():
        if any(a.tag in (_w("del"), _w("moveFrom")) for a in el.iterancestors()):
            continue
        # mc:AlternateContent carries each text box twice (Choice and Fallback).
        if any(a.tag.endswith("}Fallback") for a in el.iterancestors()):
            continue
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


def _docx_text(data: bytes) -> DocumentText:
    try:
        doc = Document(io.BytesIO(data))
        notes = _notes(doc, "/footnotes", "f", "footnote") | _notes(
            doc, "/endnotes", "e", "endnote"
        )
        lines: list[str] = []
        _blocks(doc.element.body, notes, lines)
    except Exception as e:
        raise UnreadableDocument("This Word file could not be read.") from e
    text = "\n".join(lines)
    if not text.strip():
        raise UnreadableDocument("This document has no text.")
    return DocumentText(text=text, pages=None, kind="docx")


def _txt_text(data: bytes) -> DocumentText:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1252", errors="replace")
    if not text.strip():
        raise UnreadableDocument("This document has no text.")
    return DocumentText(text=text, pages=None, kind="txt")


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
