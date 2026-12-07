"""Upload size limit enforced on the wire, before and while the body is read.

FastAPI parses a multipart body completely before the route runs, so a limit inside the route
only fires after the whole upload was accepted. This ASGI middleware refuses on the declared
`Content-Length` without reading anything, and counts the bytes actually received so a missing
or understated `Content-Length` (or a chunked upload) stops at the limit too.
"""

from __future__ import annotations

from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

MULTIPART_OVERHEAD_BYTES = 64 * 1024
"""Boundaries and part headers around the file. The route still checks the file itself."""


class BodyLimitMiddleware:
    def __init__(self, app: ASGIApp, *, path: str, max_file_bytes: int, detail: str):
        self.app = app
        self.path = path
        self.max_body_bytes = max_file_bytes + MULTIPART_OVERHEAD_BYTES
        self.detail = detail

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] != "http"
            or scope["method"] != "POST"
            or scope["path"] != self.path
        ):
            await self.app(scope, receive, send)
            return

        declared = _content_length(scope)
        if declared is not None and declared > self.max_body_bytes:
            await self._refuse(scope, receive, send)
            return

        received = 0

        async def counting_receive() -> Message:
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.max_body_bytes:
                    # An HTTPException passes through FastAPI's body parsing unchanged.
                    raise HTTPException(413, self.detail)
            return message

        await self.app(scope, counting_receive, send)

    async def _refuse(self, scope: Scope, receive: Receive, send: Send) -> None:
        response = JSONResponse({"detail": self.detail}, status_code=413)
        await response(scope, receive, send)


def _content_length(scope: Scope) -> int | None:
    for name, value in scope["headers"]:
        if name == b"content-length":
            try:
                return int(value)
            except ValueError:
                return None
    return None
