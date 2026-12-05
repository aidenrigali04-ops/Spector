"""Text extraction from uploaded documents (PDF, Word, plain text).

Deterministic and text-layer only: a scanned PDF has no text to extract, and we say so instead of
guessing with OCR.
"""

from __future__ import annotations

import io
from typing import Literal

from docx import Document
from pydantic import BaseModel
from pypdf import PdfReader

MAX_UPLOAD_BYTES = 4 * 1024 * 1024
"""Vercel's request body cap is 4.5 MB; leave room for multipart framing."""

NO_TEXT_LAYER = "This PDF has no text layer. Scanned documents aren't supported yet."

DocumentKind = Literal["pdf", "docx", "txt"]


class DocumentText(BaseModel):
    text: str
    pages: int | None
    kind: DocumentKind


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


def _pdf_text(data: bytes) -> DocumentText:
    try:
        reader = PdfReader(io.BytesIO(data))
        page_texts = [(page.extract_text() or "") for page in reader.pages]
    except Exception as e:
        raise UnreadableDocument("This PDF could not be read.") from e
    text = "\n\n".join(t.strip() for t in page_texts if t.strip())
    if not text:
        raise UnreadableDocument(NO_TEXT_LAYER)
    return DocumentText(text=text, pages=len(page_texts), kind="pdf")


def _docx_text(data: bytes) -> DocumentText:
    try:
        doc = Document(io.BytesIO(data))
        parts = [p.text for p in doc.paragraphs]
        for table in doc.tables:
            for row in table.rows:
                parts.extend(cell.text for cell in row.cells)
    except Exception as e:
        raise UnreadableDocument("This Word file could not be read.") from e
    text = "\n".join(p for p in parts if p.strip())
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
