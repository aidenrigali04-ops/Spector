"""Run untrusted parsing in a worker process that can be killed.

A thread cannot be stopped from outside, so a parse that hangs in a thread keeps burning a core
and a worker slot for good. A process can be killed, so a timed-out parse really stops, its
memory goes back to the system, and a crash (for example out of memory) cannot take the service
down. Each call gets a fresh process from a forkserver that already imported the parsers, so
there is no pool state for a bad file to poison and a start costs a fork, not an import.
"""

from __future__ import annotations

import asyncio
import multiprocessing
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from multiprocessing.connection import Connection
from typing import Any

MAX_CONCURRENT_PARSES = 4
"""Worker processes alive at once; more uploads wait their turn instead of piling up memory."""

_methods = multiprocessing.get_all_start_methods()
_ctx = multiprocessing.get_context(
    "forkserver" if "forkserver" in _methods else "spawn"
)
if _ctx.get_start_method() == "forkserver":
    _ctx.set_forkserver_preload(["spector_verify.documents"])

_supervisors = ThreadPoolExecutor(
    max_workers=MAX_CONCURRENT_PARSES, thread_name_prefix="parse-supervisor"
)


class IsolatedTimeout(Exception):
    """The worker ran past its time limit and was killed."""


class IsolatedCrash(Exception):
    """The worker died without an answer."""


def _worker(conn: Connection, fn: Callable[..., Any], args: tuple[Any, ...]) -> None:
    try:
        message: tuple[str, Any] = ("ok", fn(*args))
    except BaseException as e:  # noqa: BLE001 - everything goes back to the caller
        message = ("error", e)
    try:
        conn.send(message)
    except Exception:  # noqa: BLE001 - an unpicklable result or error
        conn.send(("error", IsolatedCrash("the worker's answer could not be sent")))
    finally:
        conn.close()


def _run_blocking(fn: Callable[..., Any], args: tuple[Any, ...], timeout: float) -> Any:
    reader, writer = _ctx.Pipe(duplex=False)
    proc = _ctx.Process(target=_worker, args=(writer, fn, args), daemon=True)
    proc.start()
    writer.close()
    try:
        if not reader.poll(timeout):
            raise IsolatedTimeout(f"no answer within {timeout} seconds")
        try:
            kind, payload = reader.recv()
        except EOFError as e:
            raise IsolatedCrash("the worker exited without an answer") from e
        if kind == "error":
            raise payload
        return payload
    finally:
        if proc.is_alive():
            proc.kill()
        proc.join(5)
        reader.close()


async def run_isolated(fn: Callable[..., Any], *args: Any, timeout: float) -> Any:
    """Call `fn(*args)` in a fresh process; kill it after `timeout` seconds.

    `fn` and `args` must be picklable (a module-level function). An exception raised by `fn`
    is re-raised here. Raises IsolatedTimeout or IsolatedCrash otherwise.
    """
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(_supervisors, _run_blocking, fn, args, timeout)
