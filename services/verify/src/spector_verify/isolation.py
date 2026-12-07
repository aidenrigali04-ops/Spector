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
import resource
import sys
import threading
import time
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from multiprocessing.connection import Connection
from typing import Any

MAX_CONCURRENT_PARSES = 2
"""Worker processes alive at once. All slots busy means new uploads wait, then are refused.
Sized for a 2 GiB hosted instance (Vercel's standard function size) that serves several requests at
once: MAX_CONCURRENT_PARSES * WORKER_MEMORY_LIMIT_BYTES + PARENT_RESERVE_BYTES must stay within it."""

PARENT_RESERVE_BYTES = 512 * 1024**2
"""Room kept for the web process (it holds the uploads) and the forkserver, outside the worker caps."""

SLOT_WAIT_SECONDS = 3.0
"""How long a request waits for a free slot before it is told the service is busy. Waiting plus
the parse limit (20 s in app.py) plus the kill stays under the web client's 30 s timeout."""

WORKER_MEMORY_LIMIT_BYTES = 768 * 1024**2
"""Address-space cap for a worker (Linux only); a runaway parse dies alone instead of the host.
Address space counts mapped libraries, so it sits well above the memory a parse really uses."""

_slots = threading.BoundedSemaphore(MAX_CONCURRENT_PARSES)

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


class ServiceBusy(Exception):
    """Every worker slot stayed taken for the whole wait; try again shortly."""


def _limit_memory() -> None:
    """Cap the worker's memory. RLIMIT_AS is reliable on Linux only, so skip it elsewhere."""
    if not sys.platform.startswith("linux"):
        return
    try:
        _, hard = resource.getrlimit(resource.RLIMIT_AS)
        limit = (
            WORKER_MEMORY_LIMIT_BYTES
            if hard == resource.RLIM_INFINITY
            else min(WORKER_MEMORY_LIMIT_BYTES, hard)
        )
        resource.setrlimit(resource.RLIMIT_AS, (limit, limit))
    except (ValueError, OSError):
        pass  # no cap is better than no parse


def _worker(conn: Connection, fn: Callable[..., Any], args: tuple[Any, ...]) -> None:
    _limit_memory()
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


def _run_blocking(
    fn: Callable[..., Any],
    args: tuple[Any, ...],
    timeout: float,
    slots: threading.BoundedSemaphore,
) -> Any:
    """Runs in a supervisor thread; owns one slot until the worker is gone."""
    deadline = time.monotonic() + timeout
    reader: Connection | None = None
    writer: Connection | None = None
    try:
        try:
            reader, writer = _ctx.Pipe(duplex=False)
            proc = _ctx.Process(target=_worker, args=(writer, fn, args), daemon=True)
            proc.start()
        except OSError as e:  # out of file descriptors, processes or memory
            raise IsolatedCrash("the worker could not be started") from e
        writer.close()
        try:
            if not reader.poll(max(0.0, deadline - time.monotonic())):
                raise IsolatedTimeout(f"no answer within {timeout} seconds")
            try:
                kind, payload = reader.recv()
            except EOFError as e:
                raise IsolatedCrash("the worker exited without an answer") from e
            if isinstance(payload, MemoryError):
                raise IsolatedCrash("the worker ran out of memory") from payload
            if kind == "error":
                raise payload
            return payload
        finally:
            if proc.is_alive():
                proc.kill()
            proc.join(5)
    finally:
        # Every exit path closes what was opened and gives the slot back.
        for end in (writer, reader):
            if end is not None:
                end.close()
        slots.release()


async def run_isolated(fn: Callable[..., Any], *args: Any, timeout: float) -> Any:
    """Call `fn(*args)` in a fresh process; kill it after `timeout` seconds.

    `fn` and `args` must be picklable (a module-level function). An exception raised by `fn`
    is re-raised here. Raises IsolatedTimeout or IsolatedCrash for a worker that overran or
    died, and ServiceBusy when no slot freed up within SLOT_WAIT_SECONDS.
    """
    loop = asyncio.get_running_loop()
    slots = _slots
    wait_until = loop.time() + SLOT_WAIT_SECONDS
    while not slots.acquire(blocking=False):
        if loop.time() >= wait_until:
            raise ServiceBusy("every parse slot is in use")
        await asyncio.sleep(0.05)
    try:
        work = _supervisors.submit(_run_blocking, fn, args, timeout, slots)
    except BaseException:
        slots.release()
        raise

    def give_back_if_never_run(f: Future[Any]) -> None:
        # A work item cancelled while still queued never reaches _run_blocking's release.
        if f.cancelled():
            slots.release()

    work.add_done_callback(give_back_if_never_run)
    return await asyncio.wrap_future(work, loop=loop)
