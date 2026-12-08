"""Parsing runs in a worker process that is killed when it overruns."""

from __future__ import annotations

import asyncio
import os
import sys
import threading
import time

import conftest
import pytest
from fastapi.testclient import TestClient

from spector_verify import app as app_module
from spector_verify import isolation
from spector_verify.app import app
from spector_verify.isolation import (
    IsolatedCrash,
    IsolatedTimeout,
    ServiceBusy,
    run_isolated,
)

client = TestClient(app)


def _alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


def test_work_runs_in_another_process():
    pid = asyncio.run(run_isolated(conftest.return_pid, timeout=20))
    assert pid != os.getpid()


def test_an_overrunning_worker_is_actually_killed(tmp_path):
    pidfile = tmp_path / "pid"
    started = time.monotonic()
    with pytest.raises(IsolatedTimeout):
        asyncio.run(
            run_isolated(conftest.record_pid_then_sleep, str(pidfile), timeout=1.5)
        )
    assert time.monotonic() - started < 10
    pid = int(pidfile.read_text())
    deadline = time.monotonic() + 5
    while _alive(pid) and time.monotonic() < deadline:
        time.sleep(0.05)
    assert not _alive(pid)


def test_a_crashing_worker_is_reported_not_raised_as_a_hang():
    with pytest.raises(IsolatedCrash):
        asyncio.run(run_isolated(os._exit, 3, timeout=20))


def test_a_timed_out_upload_is_a_422_and_the_next_one_works(monkeypatch, brief_pdf):
    monkeypatch.setattr(app_module, "PARSE_TIMEOUT_SECONDS", 1.5)
    monkeypatch.setattr(app_module, "parse_document", conftest.slow_parse)
    r = client.post(
        "/v1/documents/text", files={"file": ("b.pdf", brief_pdf, "application/pdf")}
    )
    assert r.status_code == 422
    assert "took too long" in r.json()["detail"]
    monkeypatch.undo()
    ok = client.post(
        "/v1/documents/text", files={"file": ("b.pdf", brief_pdf, "application/pdf")}
    )
    assert ok.status_code == 200
    assert ok.json()["pages"] == 2


def test_a_slow_parse_does_not_block_other_requests(monkeypatch, brief_pdf):
    monkeypatch.setattr(app_module, "PARSE_TIMEOUT_SECONDS", 4)
    monkeypatch.setattr(app_module, "parse_document", conftest.slow_parse)
    result: dict[str, int] = {}

    def slow_upload() -> None:
        r = client.post(
            "/v1/documents/text",
            files={"file": ("b.pdf", brief_pdf, "application/pdf")},
        )
        result["status"] = r.status_code

    t = threading.Thread(target=slow_upload)
    t.start()
    time.sleep(1)
    started = time.monotonic()
    assert client.get("/health").status_code == 200
    assert time.monotonic() - started < 1
    t.join(20)
    assert result["status"] == 422


def test_when_every_slot_is_busy_the_next_request_is_refused_fast(
    monkeypatch, brief_pdf
):
    monkeypatch.setattr(isolation, "_slots", threading.BoundedSemaphore(2))
    monkeypatch.setattr(isolation, "SLOT_WAIT_SECONDS", 0.3)
    monkeypatch.setattr(app_module, "PARSE_TIMEOUT_SECONDS", 3)
    monkeypatch.setattr(app_module, "parse_document", conftest.slow_parse)
    statuses: list[int] = []

    def slow_upload() -> None:
        r = client.post(
            "/v1/documents/text",
            files={"file": ("b.pdf", brief_pdf, "application/pdf")},
        )
        statuses.append(r.status_code)

    holders = [threading.Thread(target=slow_upload) for _ in range(2)]
    for t in holders:
        t.start()
    time.sleep(1.2)  # both slots are now held by hung parses
    started = time.monotonic()
    busy = client.post(
        "/v1/documents/text", files={"file": ("b.pdf", brief_pdf, "application/pdf")}
    )
    assert time.monotonic() - started < 2
    assert busy.status_code == 503
    assert busy.headers["retry-after"]
    for t in holders:
        t.join(20)
    assert statuses == [422, 422]
    monkeypatch.undo()
    monkeypatch.setattr(isolation, "_slots", threading.BoundedSemaphore(2))
    ok = client.post(
        "/v1/documents/text", files={"file": ("b.pdf", brief_pdf, "application/pdf")}
    )
    assert ok.status_code == 200


def test_waiting_for_a_slot_plus_parsing_fits_in_the_clients_30_seconds():
    assert isolation.SLOT_WAIT_SECONDS + app_module.PARSE_TIMEOUT_SECONDS + 5 < 30


def test_a_free_slot_is_taken_after_a_short_wait(monkeypatch):
    slots = threading.BoundedSemaphore(1)
    slots.acquire()
    monkeypatch.setattr(isolation, "_slots", slots)
    monkeypatch.setattr(isolation, "SLOT_WAIT_SECONDS", 2)
    threading.Timer(0.3, slots.release).start()
    assert asyncio.run(run_isolated(conftest.return_pid, timeout=20)) != os.getpid()


def test_no_free_slot_raises_service_busy(monkeypatch):
    slots = threading.BoundedSemaphore(1)
    slots.acquire()
    monkeypatch.setattr(isolation, "_slots", slots)
    monkeypatch.setattr(isolation, "SLOT_WAIT_SECONDS", 0.2)
    with pytest.raises(ServiceBusy):
        asyncio.run(run_isolated(conftest.return_pid, timeout=20))


def test_a_process_that_cannot_start_is_a_crash_and_frees_its_slot(monkeypatch):
    class Boom:
        def __init__(self, *_a, **_k):
            pass

        def start(self):
            raise OSError("cannot fork")

    real = isolation._ctx
    stub = type("Ctx", (), {"Pipe": staticmethod(real.Pipe), "Process": Boom})
    slots = threading.BoundedSemaphore(1)
    monkeypatch.setattr(isolation, "_slots", slots)
    monkeypatch.setattr(isolation, "_ctx", stub)
    with pytest.raises(IsolatedCrash):
        asyncio.run(run_isolated(conftest.return_pid, timeout=20))
    assert slots.acquire(blocking=False)  # the slot came back


def test_a_worker_out_of_memory_is_a_crash_not_a_500():
    with pytest.raises(IsolatedCrash):
        asyncio.run(run_isolated(conftest.raise_memory_error, timeout=20))


def test_workers_get_a_memory_limit_on_linux_only(monkeypatch):
    calls: list[tuple[int, tuple[int, int]]] = []
    monkeypatch.setattr(
        isolation.resource, "setrlimit", lambda r, lim: calls.append((r, lim))
    )
    monkeypatch.setattr(
        isolation.resource,
        "getrlimit",
        lambda _r: (0, isolation.resource.RLIM_INFINITY),
    )
    monkeypatch.setattr(isolation.sys, "platform", "darwin")
    isolation._limit_memory()
    assert calls == []
    monkeypatch.setattr(isolation.sys, "platform", "linux")
    isolation._limit_memory()
    limit = isolation.WORKER_MEMORY_LIMIT_BYTES
    assert calls == [(isolation.resource.RLIMIT_AS, (limit, limit))]


def test_all_workers_at_their_cap_plus_the_parent_reserve_fit_a_2_gib_instance():
    workers = isolation.MAX_CONCURRENT_PARSES * isolation.WORKER_MEMORY_LIMIT_BYTES
    assert workers + isolation.PARENT_RESERVE_BYTES <= 2 * 1024**3


@pytest.mark.skipif(
    not sys.platform.startswith("linux"), reason="RLIMIT_AS is applied on Linux only"
)
def test_a_worker_that_allocates_past_its_cap_is_a_crash():
    over = isolation.WORKER_MEMORY_LIMIT_BYTES + 256 * 1024**2
    with pytest.raises(IsolatedCrash):
        asyncio.run(run_isolated(conftest.allocate, over, timeout=20))


def test_a_pipe_that_cannot_be_created_does_not_leak_the_slot(monkeypatch):
    slots = threading.BoundedSemaphore(1)
    monkeypatch.setattr(isolation, "_slots", slots)
    real = isolation._ctx

    def broken_pipe(*_a, **_k):
        raise OSError("too many open files")

    boom = type("Ctx", (), {"Pipe": staticmethod(broken_pipe), "Process": real.Process})
    monkeypatch.setattr(isolation, "_ctx", boom)
    with pytest.raises(IsolatedCrash):
        asyncio.run(run_isolated(conftest.return_pid, timeout=20))
    assert slots.acquire(blocking=False)  # the slot came back
    slots.release()
    monkeypatch.setattr(isolation, "_ctx", real)
    assert asyncio.run(run_isolated(conftest.return_pid, timeout=20)) != os.getpid()


def test_a_request_cancelled_while_queued_gives_its_slot_back(monkeypatch):
    from concurrent.futures import ThreadPoolExecutor

    slots = threading.BoundedSemaphore(1)
    gate = threading.Event()
    pool = ThreadPoolExecutor(max_workers=1)
    pool.submit(gate.wait)  # the only supervisor thread is busy, so our item queues
    monkeypatch.setattr(isolation, "_slots", slots)
    monkeypatch.setattr(isolation, "_supervisors", pool)

    async def main() -> None:
        task = asyncio.create_task(run_isolated(conftest.return_pid, timeout=20))
        await asyncio.sleep(0.3)
        assert not slots.acquire(blocking=False)  # held by the queued request
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        await asyncio.sleep(0.1)

    asyncio.run(main())
    gate.set()
    pool.shutdown(wait=True)
    assert slots.acquire(blocking=False)
    with pytest.raises(ValueError):  # and it was released exactly once
        slots.release()
        slots.release()
