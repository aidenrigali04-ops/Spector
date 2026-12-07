"""Specter verify service: deterministic citation extraction and quote matching.

Internal service: called only by the Specter web app, authenticated with a shared key.
"""

from __future__ import annotations

import hmac
import os
from typing import Annotated

from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile, status
from pydantic import BaseModel, Field, model_validator

from .documents import (
    MAX_UPLOAD_BYTES,
    DocumentText,
    UnreadableDocument,
    UnsupportedDocument,
    extract_document_text,
)
from .extract import ExtractedCitation, extract_citations
from .quotes import Page, QuoteMatch, match_quote, match_quote_in_pages

# Briefs and opinions are long, but a single request above this is almost certainly a mistake.
MAX_TEXT_CHARS = 2_000_000

app = FastAPI(title="Specter Verify", version="0.1.0", docs_url=None, redoc_url=None)


def require_internal_key(
    x_specter_internal_key: Annotated[str | None, Header()] = None,
) -> None:
    """Shared-key auth. Required whenever SPECTER_VERIFY_KEY is set (always, in production)."""
    expected = os.environ.get("SPECTER_VERIFY_KEY")
    if not expected:
        if os.environ.get("SPECTER_ENV", "development") == "production":
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE, "verify service is not configured"
            )
        return
    if not x_specter_internal_key or not hmac.compare_digest(
        x_specter_internal_key, expected
    ):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid internal key")


class ExtractRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)


class ExtractResponse(BaseModel):
    citations: list[ExtractedCitation]


class QuoteMatchRequest(BaseModel):
    quote: str = Field(min_length=1, max_length=20_000)
    source_text: str | None = Field(
        default=None, min_length=1, max_length=MAX_TEXT_CHARS
    )
    pages: list[Page] | None = Field(default=None, min_length=1, max_length=5000)

    @model_validator(mode="after")
    def _exactly_one_source(self) -> QuoteMatchRequest:
        if (self.source_text is None) == (self.pages is None):
            raise ValueError("provide exactly one of source_text or pages")
        if (
            self.pages is not None
            and sum(len(p.text) for p in self.pages) > MAX_TEXT_CHARS
        ):
            raise ValueError("pages are too long")
        return self


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/v1/extract", dependencies=[Depends(require_internal_key)])
def extract(req: ExtractRequest) -> ExtractResponse:
    return ExtractResponse(citations=extract_citations(req.text))


@app.post("/v1/quotes/match", dependencies=[Depends(require_internal_key)])
def quotes_match(req: QuoteMatchRequest) -> QuoteMatch:
    if req.pages is not None:
        return match_quote_in_pages(req.quote, req.pages)
    assert req.source_text is not None
    return match_quote(req.quote, req.source_text)


@app.post("/v1/documents/text", dependencies=[Depends(require_internal_key)])
async def documents_text(file: Annotated[UploadFile, File()]) -> DocumentText:
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "The file is larger than 4 MB.")
    try:
        return extract_document_text(file.filename, file.content_type, data)
    except UnsupportedDocument as e:
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, str(e)) from e
    except UnreadableDocument as e:
        raise HTTPException(422, str(e)) from e
