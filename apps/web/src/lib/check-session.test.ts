import type { RunEvent } from "@spector/core";
import { describe, expect, it, vi } from "vitest";
import {
  addRecent,
  CHECKS_OFF_COPY,
  EMPTY_SESSION,
  MAX_RECENT,
  NOTHING_TO_CHECK_COPY,
  noticeFor,
  parseSession,
  postCheck,
  recordSummary,
  retryAction,
  serializeSession,
  sourceFor,
  stepsFromEvents,
  type RecentCheck,
} from "./check-session";

const recent = (id: string, extra: Partial<RecentCheck> = {}): RecentCheck => ({
  id,
  name: "Pasted text",
  size: "1 KB",
  pasted: true,
  mode: "quick",
  startedAt: "2026-12-06T10:00:00.000Z",
  ...extra,
});

describe("sourceFor", () => {
  it("turns pasted text into a text source named Pasted text", () => {
    expect(sourceFor({ text: "  Roe v. Wade, 410 U.S. 113 (1973)  ", mode: "quick" })).toEqual({
      source: { kind: "text", text: "  Roe v. Wade, 410 U.S. 113 (1973)  ", name: "Pasted text" },
    });
  });

  it("keeps a name the caller gives", () => {
    expect(sourceFor({ text: "x", name: "Brief.docx", mode: "thorough" })).toEqual({
      source: { kind: "text", text: "x", name: "Brief.docx" },
    });
  });

  it("refuses blank text with the one-line prompt", () => {
    expect(sourceFor({ text: " \n ", mode: "quick" })).toEqual({ reason: NOTHING_TO_CHECK_COPY });
  });

  it("passes a file through", () => {
    const file = new File(["abc"], "brief.pdf");
    expect(sourceFor({ file, mode: "quick" })).toEqual({ source: { kind: "file", file } });
  });
});

describe("postCheck", () => {
  const ok = () => new Response(JSON.stringify({ runId: "run_1" }), { status: 200 });

  it("sends text as JSON with the mode, never a model id", async () => {
    const fetchImpl = vi.fn(async () => ok());
    const result = await postCheck({ kind: "text", text: "hello", name: "Pasted text" }, "thorough", { fetch: fetchImpl });
    expect(result).toEqual({ ok: true, runId: "run_1" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/checks");
    expect(JSON.parse(init.body as string)).toEqual({ text: "hello", mode: "thorough" });
  });

  it("sends a file as a form with the mode", async () => {
    const fetchImpl = vi.fn(async () => ok());
    await postCheck({ kind: "file", file: new File(["abc"], "brief.pdf") }, "quick", { fetch: fetchImpl });
    const form = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
    expect(form.get("mode")).toBe("quick");
    expect((form.get("file") as File).name).toBe("brief.pdf");
    expect(form.has("spectorModel")).toBe(false);
  });

  it("reports checks being off", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 404 }));
    expect(await postCheck({ kind: "text", text: "x", name: "Pasted text" }, "quick", { fetch: fetchImpl })).toEqual({
      ok: false,
      error: { kind: "disabled" },
    });
  });

  it("reports a network failure as retryable", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("offline");
    });
    const result = await postCheck({ kind: "text", text: "x", name: "Pasted text" }, "quick", { fetch: fetchImpl });
    expect(result.ok).toBe(false);
    if (!result.ok && result.error.kind === "error") expect(result.error.retry).toBe(true);
  });
});

describe("noticeFor", () => {
  it("words checks being off without offering a retry", () => {
    expect(noticeFor({ kind: "disabled" })).toEqual({ message: CHECKS_OFF_COPY, retry: false });
  });
  it("keeps the server's message and whether a retry can help", () => {
    expect(noticeFor({ kind: "error", message: "Too big.", retry: false })).toEqual({ message: "Too big.", retry: false });
  });
});

describe("session storage", () => {
  it("round-trips", () => {
    const state = { current: "a", recent: [recent("a", { summary: "2 citations: 2 verified" })] };
    expect(parseSession(serializeSession(state))).toEqual(state);
  });

  it("treats empty, broken or foreign JSON as an empty session", () => {
    expect(parseSession("")).toEqual(EMPTY_SESSION);
    expect(parseSession("{nope")).toEqual(EMPTY_SESSION);
    expect(parseSession(JSON.stringify({ current: 4, recent: "x" }))).toEqual(EMPTY_SESSION);
  });

  it("drops malformed recent entries and a current id that isn't among them", () => {
    const raw = JSON.stringify({ current: "zzz", recent: [recent("a"), { id: 3 }, recent("b", { mode: "deep" as never })] });
    expect(parseSession(raw)).toEqual({ current: null, recent: [recent("a")] });
  });

  it("never stores the text of a check", () => {
    const state = addRecent(EMPTY_SESSION, recent("a"));
    expect(serializeSession(state)).not.toContain("Roe");
    expect(Object.keys(JSON.parse(serializeSession(state)).recent[0]).sort()).toEqual(
      ["id", "mode", "name", "pasted", "size", "startedAt"].sort(),
    );
  });
});

describe("addRecent", () => {
  it("puts the newest first and makes it current", () => {
    const s = addRecent(addRecent(EMPTY_SESSION, recent("a")), recent("b"));
    expect(s.current).toBe("b");
    expect(s.recent.map((r) => r.id)).toEqual(["b", "a"]);
  });

  it("does not list a run twice", () => {
    const s = addRecent(addRecent(EMPTY_SESSION, recent("a")), recent("a", { name: "again" }));
    expect(s.recent).toHaveLength(1);
    expect(s.recent[0]!.name).toBe("again");
  });

  it(`keeps at most ${MAX_RECENT}`, () => {
    let s = EMPTY_SESSION;
    for (let i = 0; i < MAX_RECENT + 5; i++) s = addRecent(s, recent(`r${i}`));
    expect(s.recent).toHaveLength(MAX_RECENT);
    expect(s.recent[0]!.id).toBe(`r${MAX_RECENT + 4}`);
  });
});

describe("recordSummary", () => {
  it("sets the summary on that run only", () => {
    const s = recordSummary(addRecent(addRecent(EMPTY_SESSION, recent("a")), recent("b")), "a", "1 citation: 1 verified");
    expect(s.recent.find((r) => r.id === "a")!.summary).toBe("1 citation: 1 verified");
    expect(s.recent.find((r) => r.id === "b")!.summary).toBeUndefined();
  });

  it("returns the same object when nothing changes, so no write loops", () => {
    const s = recordSummary(addRecent(EMPTY_SESSION, recent("a")), "a", "x");
    expect(recordSummary(s, "a", "x")).toBe(s);
    expect(recordSummary(s, "missing", "x")).toBe(s);
    expect(recordSummary(s, "a", "")).toBe(s);
  });
});

describe("stepsFromEvents", () => {
  const base = { runId: "r", at: "2026-12-06T10:00:00.000Z" };
  it("lists each stage once, in the order it started, with its state", () => {
    const events = [
      { ...base, seq: 0, type: "step_started", step: "read_document" },
      { ...base, seq: 1, type: "step_completed", step: "read_document", durationMs: 10 },
      { ...base, seq: 2, type: "step_started", step: "find_citations" },
    ] as RunEvent[];
    expect(stepsFromEvents(events)).toEqual([
      { step: "read_document", label: "Reading the document", state: "done" },
      { step: "find_citations", label: "Finding citations", state: "running" },
    ]);
  });

  it("is empty before any stage starts", () => {
    expect(stepsFromEvents([])).toEqual([]);
  });
});

describe("retryAction", () => {
  const problem = (action: "restart" | "reconnect") => ({ title: "t", detail: "d", action });
  it("retries a start that failed for a reason worth retrying", () => {
    expect(retryAction({ notice: { message: "m", retry: true }, problem: null, canRestart: false })).toBe("start");
    expect(retryAction({ notice: { message: "m", retry: false }, problem: null, canRestart: false })).toBeNull();
  });
  it("reconnects a lost stream", () => {
    expect(retryAction({ notice: null, problem: problem("reconnect"), canRestart: false })).toBe("reconnect");
  });
  it("restarts only while the text is still in memory", () => {
    expect(retryAction({ notice: null, problem: problem("restart"), canRestart: true })).toBe("restart");
    expect(retryAction({ notice: null, problem: problem("restart"), canRestart: false })).toBeNull();
  });
  it("has nothing to retry while a run is going", () => {
    expect(retryAction({ notice: null, problem: null, canRestart: true })).toBeNull();
  });
});

describe("postCheck abort", () => {
  it("passes the signal to fetch", async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ runId: "r" }), { status: 200 }));
    await postCheck({ kind: "text", text: "x", name: "Pasted text" }, "quick", { fetch: fetchImpl, signal: controller.signal });
    expect((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].signal).toBe(controller.signal);
  });
});
