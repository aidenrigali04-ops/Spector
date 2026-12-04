"""Spector verify service: deterministic citation extraction and quote matching.

Internal service: called only by the Spector web app, authenticated with a shared key.
"""

from __future__ import annotations

import hmac
import os
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, status
from pydantic import BaseModel, Field

from .extract import ExtractedCitation, extract_citations
from .quotes import QuoteMatch, match_quote

# Briefs and opinions are long, but a single request above this is almost certainly a mistake.
MAX_TEXT_CHARS = 2_000_000

app = FastAPI(title="Spector Verify", version="0.1.0", docs_url=None, redoc_url=None)


def require_internal_key(
    x_spector_internal_key: Annotated[str | None, Header()] = None,
) -> None:
    """Shared-key auth. Required whenever SPECTOR_VERIFY_KEY is set (always, in production)."""
    expected = os.environ.get("SPECTOR_VERIFY_KEY")
    if not expected:
        if os.environ.get("SPECTOR_ENV", "development") == "production":
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE, "verify service is not configured"
            )
        return
    if not x_spector_internal_key or not hmac.compare_digest(
        x_spector_internal_key, expected
    ):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid internal key")


class ExtractRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)


class ExtractResponse(BaseModel):
    citations: list[ExtractedCitation]


class QuoteMatchRequest(BaseModel):
    quote: str = Field(min_length=1, max_length=20_000)
    source_text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/v1/extract", dependencies=[Depends(require_internal_key)])
def extract(req: ExtractRequest) -> ExtractResponse:
    return ExtractResponse(citations=extract_citations(req.text))


@app.post("/v1/quotes/match", dependencies=[Depends(require_internal_key)])
def quotes_match(req: QuoteMatchRequest) -> QuoteMatch:
    return match_quote(req.quote, req.source_text)
