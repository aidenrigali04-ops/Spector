"""Spector verify service: deterministic citation extraction and quote matching.

Internal service: called only by the Spector web app, authenticated with a shared key.
"""

from __future__ import annotations

import hashlib
import hmac
import os
from collections.abc import Callable
from typing import Annotated, Any
from urllib.parse import urlsplit

import httpx
from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile, status
from pydantic import BaseModel, Field, model_validator

from .documents import (
    MAX_UPLOAD_BYTES,
    DocumentText,
    UnreadableDocument,
    UnsupportedDocument,
    extract_document_text,
    require_supported,
)
from .extract import ExtractedCitation, extract_citations
from .isolation import IsolatedCrash, IsolatedTimeout, ServiceBusy, run_isolated
from .limits import BodyLimitMiddleware
from .pages import (
    MAX_BATCH_PAGES,
    MAX_RECORD_PAGES,
    PageReading,
    UnreadableRecord,
)
from .places import PagePlaces, read_numbered_pages, read_places
from .quotes import Page, QuoteMatch, match_quote, match_quote_in_pages

# Briefs and opinions are long, but a single request above this is almost certainly a mistake.
MAX_TEXT_CHARS = 2_000_000

PARSE_TIMEOUT_SECONDS = 20.0
"""Hard limit for reading one PDF or Word file; the web client gives up at 30 s."""

TOO_LARGE_DETAIL = "The file is larger than 4 MB."

parse_document = extract_document_text
"""The parser run in the worker process (module-level so it can be swapped in tests)."""

app = FastAPI(title="Spector Verify", version="0.1.0", docs_url=None, redoc_url=None)
app.add_middleware(
    BodyLimitMiddleware,
    path="/v1/documents/text",
    max_file_bytes=MAX_UPLOAD_BYTES,
    detail=TOO_LARGE_DETAIL,
)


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
        raise HTTPException(413, TOO_LARGE_DETAIL)
    try:
        kind = require_supported(file.filename, file.content_type)
        if kind == "txt":  # decoding text is cheap and cannot be made to blow up
            return extract_document_text(file.filename, file.content_type, data)
        return await run_isolated(
            parse_document,
            file.filename,
            file.content_type,
            data,
            timeout=PARSE_TIMEOUT_SECONDS,
        )
    except UnsupportedDocument as e:
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, str(e)) from e
    except UnreadableDocument as e:
        raise HTTPException(422, str(e)) from e
    except IsolatedTimeout as e:
        raise HTTPException(422, "This file took too long to read.") from e
    except ServiceBusy as e:
        # 503 is not a "this file is bad" status, so the client treats it as unavailable.
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "The service is busy. Try again in a moment.",
            headers={"Retry-After": "5"},
        ) from e
    except IsolatedCrash as e:
        raise HTTPException(422, "This file could not be read.") from e


# ───────────────────────────── a matter's records, page by page ─────────────────────────────

MAX_RECORD_BYTES = 200 * 1024 * 1024
"""Matches the database's limit for a record."""

RECORD_TIMEOUT_SECONDS = 120.0
"""Hard limit for reading one batch of pages."""

read_record_pages = read_numbered_pages
"""The reader run in the worker process (module-level so it can be swapped in tests)."""


def _storage_origins() -> set[str]:
    raw = os.environ.get("SPECTOR_STORAGE_ORIGINS", "")
    return {o.strip().rstrip("/") for o in raw.split(",") if o.strip()}


def _in_storage(url: str) -> bool:
    """Only the firm's own storage: the service never fetches from or writes to anywhere else."""
    parts = urlsplit(url)
    origin = f"{parts.scheme}://{parts.netloc}"
    if origin in _storage_origins():
        return True
    # Local development only: the Supabase CLI stack on this machine.
    return (
        os.environ.get("SPECTOR_ENV", "development") != "production"
        and not _storage_origins()
        and parts.scheme == "http"
        and parts.hostname in ("127.0.0.1", "localhost")
    )


async def fetch_record(url: str, max_bytes: int) -> bytes:
    """Downloads a record's original from storage, refusing anything larger than a record may be."""
    async with (
        httpx.AsyncClient(timeout=60.0, follow_redirects=False) as client,
        client.stream("GET", url) as res,
    ):
        if res.status_code >= 500:
            res.raise_for_status()  # storage is down: the caller retries, the record isn't failed
        if res.status_code != 200:
            raise UnreadableRecord(
                "The record wasn't found in storage. Remove it and add it again."
            )
        chunks: list[bytes] = []
        size = 0
        async for chunk in res.aiter_bytes():
            size += len(chunk)
            if size > max_bytes:
                raise UnreadableRecord("The record is larger than 200 MB.")
            chunks.append(chunk)
        return b"".join(chunks)


async def put_page_image(url: str, png: bytes) -> None:
    """Uploads one page image to a signed storage upload URL."""
    async with httpx.AsyncClient(timeout=30.0, follow_redirects=False) as client:
        res = await client.put(
            url, content=png, headers={"content-type": "image/png", "x-upsert": "true"}
        )
        res.raise_for_status()


class RecordPagesRequest(BaseModel):
    source_url: str = Field(min_length=1, max_length=4000)
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    first_page: int = Field(ge=1, le=MAX_RECORD_PAGES)
    last_page: int = Field(ge=1, le=MAX_RECORD_PAGES)
    image_upload_urls: dict[int, str] = Field(
        default_factory=dict, max_length=MAX_BATCH_PAGES
    )

    @model_validator(mode="after")
    def _bounded(self) -> RecordPagesRequest:
        if (
            self.last_page < self.first_page
            or self.last_page - self.first_page + 1 > MAX_BATCH_PAGES
        ):
            raise ValueError(f"a batch is 1 to {MAX_BATCH_PAGES} pages")
        return self


class RecordPage(PageReading):
    image_uploaded: bool


class RecordPagesResponse(BaseModel):
    page_count: int
    pages: list[RecordPage]


async def _read_original(
    source_url: str,
    sha256: str,
    reader: Callable[..., Any],
    *args: object,
    timeout: float,
) -> Any:
    """What ``reader`` says about a record's original, fetched from storage and read in a worker of its own."""
    try:
        data = await fetch_record(source_url, MAX_RECORD_BYTES)
        if hashlib.sha256(data).hexdigest() != sha256:
            raise UnreadableRecord(
                "The uploaded file doesn't match the record that was filed."
            )
        return await run_isolated(reader, data, *args, timeout=timeout)
    except UnreadableRecord as e:
        raise HTTPException(422, str(e)) from e
    except IsolatedTimeout as e:
        # Busy or slow, not a bad file: 503 so the caller retries the batch.
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "These pages took too long to read."
        ) from e
    except ServiceBusy as e:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "The service is busy. Try again in a moment.",
            headers={"Retry-After": "5"},
        ) from e
    except IsolatedCrash as e:
        raise HTTPException(422, "These pages could not be read.") from e


def _only_from_storage(*urls: str) -> None:
    if not all(_in_storage(u) for u in urls):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Records are read from and written to storage only.",
        )


@app.post("/v1/records/pages", dependencies=[Depends(require_internal_key)])
async def records_pages(req: RecordPagesRequest) -> RecordPagesResponse:
    _only_from_storage(req.source_url, *req.image_upload_urls.values())
    reading, images = await _read_original(
        req.source_url,
        req.sha256,
        read_record_pages,
        req.first_page,
        req.last_page,
        bool(req.image_upload_urls),
        timeout=RECORD_TIMEOUT_SECONDS,
    )

    pages: list[RecordPage] = []
    for p in reading.pages:
        url = req.image_upload_urls.get(p.page_no)
        uploaded = False
        if url and p.page_no in images:
            try:
                await put_page_image(url, images[p.page_no])
                uploaded = True
            except httpx.HTTPError:
                uploaded = False
        pages.append(RecordPage(**p.model_dump(), image_uploaded=uploaded))
    return RecordPagesResponse(page_count=reading.page_count, pages=pages)


class RecordPlacesRequest(BaseModel):
    source_url: str = Field(min_length=1, max_length=4000)
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    page_no: int = Field(ge=1, le=MAX_RECORD_PAGES)


PLACES_TIMEOUT_SECONDS = 20.0
"""Hard limit for one page's places: somebody is looking at the page meanwhile."""


@app.post("/v1/records/places", dependencies=[Depends(require_internal_key)])
async def records_places(req: RecordPlacesRequest) -> PagePlaces:
    """Where one page's words stand on its image, and the number printed on it."""
    _only_from_storage(req.source_url)
    return await _read_original(
        req.source_url,
        req.sha256,
        read_places,
        req.page_no,
        timeout=PLACES_TIMEOUT_SECONDS,
    )
