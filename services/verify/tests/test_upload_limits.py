"""The 4 MB limit is enforced before and while the body is read, not after."""

from __future__ import annotations

import asyncio
import json

import pytest

from spector_verify.app import app
from spector_verify.documents import MAX_UPLOAD_BYTES
from spector_verify.limits import MULTIPART_OVERHEAD_BYTES

TOO_BIG = {"detail": "The file is larger than 4 MB."}
BOUNDARY = "xBOUNDARYx"


def _scope(content_length: int | None, path: str = "/v1/documents/text") -> dict:
    headers = [(b"content-type", f"multipart/form-data; boundary={BOUNDARY}".encode())]
    if content_length is not None:
        headers.append((b"content-length", str(content_length).encode()))
    return {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "path": path,
        "raw_path": path.encode(),
        "root_path": "",
        "query_string": b"",
        "headers": headers,
        "client": ("127.0.0.1", 1),
        "server": ("testserver", 80),
        "scheme": "http",
    }


async def _drive(scope: dict, receive) -> tuple[int, bytes]:
    status = 0
    body = b""

    async def send(message: dict) -> None:
        nonlocal status, body
        if message["type"] == "http.response.start":
            status = message["status"]
        elif message["type"] == "http.response.body":
            body += message.get("body", b"")

    await app(scope, receive, send)
    return status, body


def test_content_length_over_the_limit_is_refused_without_reading_the_body():
    reads = 0

    async def receive() -> dict:
        nonlocal reads
        reads += 1
        raise AssertionError("the body must not be read")

    declared = MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES + 1
    status, body = asyncio.run(_drive(_scope(declared), receive))
    assert status == 413
    assert json.loads(body) == TOO_BIG
    assert reads == 0


@pytest.mark.parametrize("declared", [None, 10, 0])
def test_a_missing_or_lying_content_length_still_stops_at_the_limit(declared):
    """An endless chunked stream: the reader must give up near the limit, not after the end."""
    chunk = b"a" * 65536
    opening = (
        f"--{BOUNDARY}\r\n"
        'Content-Disposition: form-data; name="file"; filename="b.txt"\r\n'
        "Content-Type: text/plain\r\n\r\n"
    ).encode()
    pulled = 0

    async def receive() -> dict:
        nonlocal pulled
        pulled += 1
        assert pulled < 10_000, "the stream was read far past the limit"
        body = opening + chunk if pulled == 1 else chunk
        return {"type": "http.request", "body": body, "more_body": True}

    status, body = asyncio.run(_drive(_scope(declared), receive))
    assert status == 413
    assert json.loads(body) == TOO_BIG
    limit = MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES
    assert (pulled - 1) * len(chunk) <= limit + len(chunk)


def test_other_routes_are_not_limited_by_the_upload_cap():
    async def receive() -> dict:
        return {"type": "http.request", "body": b"{}", "more_body": False}

    declared = MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES + 1
    status, _ = asyncio.run(_drive(_scope(declared, path="/health"), receive))
    assert status != 413
