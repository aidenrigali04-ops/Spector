"""Parsing runs in a worker process that is killed when it overruns."""

from __future__ import annotations

import asyncio
import os
import threading
import time

import conftest
import pytest
from fastapi.testclient import TestClient

from spector_verify import app as app_module
from spector_verify.app import app
from spector_verify.isolation import IsolatedCrash, IsolatedTimeout, run_isolated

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
