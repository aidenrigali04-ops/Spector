import { VerifyRejectedError, VerifyUnavailableError } from "@spector/brain";
import { MODE_LABELS, reduceRun, RunEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { ChecksEnv, flagOn } from "./env";
import {
  checksEnabled,
  DAILY_CAP_COPY,
  eventsInChunk,
  fixtureModeEnabled,
  memoryDailyRunCounter,
  parseCheckRequest,
  PING_FRAME,
  resumeFrom,
  sseFrame,
  sseFrames,
  streamResponse,
  TOO_LARGE_COPY,
  UPLOAD_LIMIT_BYTES,
} from "./checks-server";

const ON = { SPECTOR_CHECKS_ENABLED: "true" };

const noExtract = async (): Promise<{ text: string }> => {
  throw new Error("extract not expected");
};

const json = (body: unknown) =>
  new Request("http://localhost/api/checks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const upload = (file: Blob, name = "brief.pdf", extra: Record<string, string> = {}) => {
  const form = new FormData();
  form.append("file", file, name);
  for (const [k, v] of Object.entries(extra)) form.append(k, v);
  return new Request("http://localhost/api/checks", { method: "POST", body: form });
};

describe("flag parsing (one place)", () => {
  it("reads true in any case with spaces; anything else, even 1, is off", () => {
    expect(flagOn(" true ")).toBe(true);
    expect(flagOn("TRUE")).toBe(true);
    expect(flagOn("True")).toBe(true);
    expect(flagOn("1")).toBe(false);
    expect(flagOn("yes")).toBe(false);
    expect(flagOn(undefined)).toBe(false);
  });

  it("an odd value never makes the env parse throw", () => {
    const parsed = ChecksEnv.parse({
      SPECTOR_CHECKS_ENABLED: "1",
      SPECTOR_FIXTURE_MODE: "maybe",
      SPECTOR_MAX_CITATIONS_PER_RUN: "lots",
      SPECTOR_DAILY_RUN_CAP: "-3",
      SPECTOR_TREATMENT_WAIT_CAP_SECONDS: "",
      SPECTOR_TREATMENT_MAX_CASES: "all",
      SPECTOR_TREATMENT_HOURLY_REQUESTS: "-1",
      SPECTOR_TREATMENT_MINUTE_REQUESTS: "x",
      SPECTOR_FIXTURE_DELAY_MS: "9000",
    });
    expect(parsed).toEqual({
      SPECTOR_CHECKS_ENABLED: "false",
      SPECTOR_FIXTURE_MODE: "false",
      SPECTOR_MAX_CITATIONS_PER_RUN: 150,
      SPECTOR_DAILY_RUN_CAP: 50,
      SPECTOR_TREATMENT_WAIT_CAP_SECONDS: 600,
      SPECTOR_TREATMENT_MAX_CASES: 3,
      SPECTOR_TREATMENT_HOURLY_REQUESTS: 20,
      SPECTOR_TREATMENT_MINUTE_REQUESTS: 2,
      SPECTOR_FIXTURE_DELAY_MS: 0,
    });
    expect(ChecksEnv.parse({ SPECTOR_CHECKS_ENABLED: " TRUE " }).SPECTOR_CHECKS_ENABLED).toBe(
      "true",
    );
  });
});

describe("checksEnabled", () => {
  it("is off unless the flag is true", () => {
    expect(checksEnabled({})).toBe(false);
    expect(checksEnabled({ SPECTOR_CHECKS_ENABLED: "false" })).toBe(false);
    expect(checksEnabled({ SPECTOR_CHECKS_ENABLED: "" })).toBe(false);
    expect(checksEnabled({ SPECTOR_CHECKS_ENABLED: "yes" })).toBe(false);
    expect(checksEnabled({ SPECTOR_CHECKS_ENABLED: "true" })).toBe(true);
    expect(checksEnabled({ SPECTOR_CHECKS_ENABLED: " true " })).toBe(true);
    expect(checksEnabled({ SPECTOR_CHECKS_ENABLED: "TRUE" })).toBe(true);
    expect(checksEnabled({ SPECTOR_CHECKS_ENABLED: "1" })).toBe(false);
  });

  const PROD = { SPECTOR_CHECKS_ENABLED: "true", NODE_ENV: "production", VERCEL_ENV: "production" };

  it("stays off in production without a durable run counter", () => {
    expect(checksEnabled(PROD)).toBe(false);
    expect(
      checksEnabled({
        SPECTOR_CHECKS_ENABLED: "true",
        NODE_ENV: "production",
        SPECTOR_ENV: "production",
      }),
    ).toBe(false);
  });

  it("is on in production once a durable run counter is configured", () => {
    expect(checksEnabled(PROD, true)).toBe(true);
  });

  it("preview and development are unaffected", () => {
    expect(
      checksEnabled({
        SPECTOR_CHECKS_ENABLED: "true",
        NODE_ENV: "production",
        VERCEL_ENV: "preview",
      }),
    ).toBe(true);
    expect(checksEnabled({ SPECTOR_CHECKS_ENABLED: "true", NODE_ENV: "development" })).toBe(true);
  });
});

describe("fixtureModeEnabled", () => {
  it("is off by default and on only when asked for outside production", () => {
    expect(fixtureModeEnabled({})).toBe(false);
    expect(fixtureModeEnabled({ SPECTOR_FIXTURE_MODE: "true", NODE_ENV: "development" })).toBe(
      true,
    );
  });

  it("is refused in production", () => {
    expect(() =>
      fixtureModeEnabled({ SPECTOR_FIXTURE_MODE: "true", NODE_ENV: "production" }),
    ).toThrow();
    expect(fixtureModeEnabled({ SPECTOR_FIXTURE_MODE: "false", NODE_ENV: "production" })).toBe(
      false,
    );
  });
});

describe("parseCheckRequest", () => {
  it("answers 404 when checks are disabled", async () => {
    const r = await parseCheckRequest(json({ text: "Brown v. Board" }), {
      env: {},
      extractText: noExtract,
    });
    expect(r).toEqual({ ok: false, status: 404, message: "Not found" });
  });

  it("accepts pasted JSON text as 'Pasted text'", async () => {
    const r = await parseCheckRequest(json({ text: "  See 347 U.S. 483.  ", mode: "thorough" }), {
      env: ON,
      extractText: noExtract,
    });
    expect(r).toEqual({
      ok: true,
      text: "See 347 U.S. 483.",
      documentName: "Pasted text",
      mode: "thorough",
      spectorModel: "anton-3",
    });
  });

  it("runs quick, on the profile the app has always defaulted to, when no mode is given", async () => {
    const r = await parseCheckRequest(json({ text: "See 347 U.S. 483." }), {
      env: ON,
      extractText: noExtract,
    });
    expect(r).toMatchObject({ ok: true, mode: "quick", spectorModel: "fyse" });
  });

  it("accepts the old spectorModel for one release: anton-3 is thorough, everything else quick", async () => {
    for (const [spectorModel, mode] of [
      ["anton-3", "thorough"],
      ["auto", "quick"],
      ["lyxe", "quick"],
      ["fyse", "quick"],
      ["sylis", "quick"],
    ] as const) {
      const r = await parseCheckRequest(json({ text: "x", spectorModel }), {
        env: ON,
        extractText: noExtract,
      });
      expect(r).toMatchObject({ ok: true, mode });
    }
  });

  it("lets mode win when a request carries both", async () => {
    const r = await parseCheckRequest(json({ text: "x", mode: "quick", spectorModel: "anton-3" }), {
      env: ON,
      extractText: noExtract,
    });
    expect(r).toMatchObject({ ok: true, mode: "quick", spectorModel: "fyse" });
  });

  it("rejects an unknown mode or Spector model", async () => {
    for (const body of [
      { text: "x", mode: "deep" },
      { text: "x", mode: 3 },
      { text: "x", spectorModel: "gpt" },
    ]) {
      const r = await parseCheckRequest(json(body), { env: ON, extractText: noExtract });
      expect(r).toMatchObject({ ok: false, status: 400 });
    }
  });

  it("answers 400 on empty text", async () => {
    for (const body of [{ text: "" }, { text: "   \n " }, {}, { text: 5 }]) {
      const r = await parseCheckRequest(json(body), { env: ON, extractText: noExtract });
      expect(r).toMatchObject({ ok: false, status: 400 });
    }
  });

  it("answers 400 on malformed JSON", async () => {
    const req = new Request("http://localhost/api/checks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    expect(await parseCheckRequest(req, { env: ON, extractText: noExtract })).toMatchObject({
      ok: false,
      status: 400,
    });
  });

  it("answers 413 for a file over 4 MB, before extracting it", async () => {
    const big = new Blob([new Uint8Array(UPLOAD_LIMIT_BYTES + 1)]);
    const r = await parseCheckRequest(upload(big), { env: ON, extractText: noExtract });
    expect(r).toEqual({ ok: false, status: 413, message: TOO_LARGE_COPY });
    expect(TOO_LARGE_COPY).toBe("Files up to 4 MB for now");
  });

  it("answers 413 from the declared length, without reading the body", async () => {
    const req = new Request("http://localhost/api/checks", {
      method: "POST",
      headers: {
        "content-type": "multipart/form-data; boundary=x",
        "content-length": String(UPLOAD_LIMIT_BYTES * 2),
      },
      body: "--x--",
    });
    expect(await parseCheckRequest(req, { env: ON, extractText: noExtract })).toMatchObject({
      ok: false,
      status: 413,
    });
  });

  it("answers 413 for pasted text over 4 MB", async () => {
    const r = await parseCheckRequest(json({ text: "a".repeat(UPLOAD_LIMIT_BYTES + 1) }), {
      env: ON,
      extractText: noExtract,
    });
    expect(r).toMatchObject({ ok: false, status: 413 });
  });

  it("extracts a file's text and names the run after the file", async () => {
    const seen: string[] = [];
    const r = await parseCheckRequest(
      upload(new Blob(["%PDF"]), "Opening Brief.pdf", { spectorModel: "lyxe" }),
      {
        env: ON,
        extractText: async (_file, name) => {
          seen.push(name);
          return { text: "  See 347 U.S. 483.  " };
        },
      },
    );
    expect(seen).toEqual(["Opening Brief.pdf"]);
    expect(r).toEqual({
      ok: true,
      text: "See 347 U.S. 483.",
      documentName: "Opening Brief.pdf",
      mode: "quick",
      spectorModel: "fyse",
    });
  });

  it("reads the mode from a form upload, and rejects an unknown one", async () => {
    const extractText = async () => ({ text: "See 347 U.S. 483." });
    const thorough = await parseCheckRequest(
      upload(new Blob(["%PDF"]), "b.pdf", { mode: "thorough" }),
      { env: ON, extractText },
    );
    expect(thorough).toMatchObject({ ok: true, mode: "thorough", spectorModel: "anton-3" });
    const old = await parseCheckRequest(
      upload(new Blob(["%PDF"]), "b.pdf", { spectorModel: "anton-3" }),
      { env: ON, extractText },
    );
    expect(old).toMatchObject({ ok: true, mode: "thorough" });
    const bad = await parseCheckRequest(upload(new Blob(["%PDF"]), "b.pdf", { mode: "deep" }), {
      env: ON,
      extractText,
    });
    expect(bad).toMatchObject({ ok: false, status: 400 });
  });

  it("passes the verify service's rejection through (422)", async () => {
    const r = await parseCheckRequest(upload(new Blob(["x"])), {
      env: ON,
      extractText: async () => {
        throw new VerifyRejectedError(422, "This PDF has no text layer.");
      },
    });
    expect(r).toEqual({ ok: false, status: 422, message: "This PDF has no text layer." });
  });

  it("never passes an unreachable verify service's error text through", async () => {
    const r = await parseCheckRequest(upload(new Blob(["x"])), {
      env: ON,
      extractText: async () => {
        throw new VerifyUnavailableError("verify service returned HTTP 500 at 10.0.0.3");
      },
    });
    expect(r).toMatchObject({ ok: false, status: 503 });
    expect(JSON.stringify(r)).not.toMatch(/HTTP 500|10\.0\.0\.3/);
  });

  it("answers 400 when a file has no text", async () => {
    const r = await parseCheckRequest(upload(new Blob(["x"])), {
      env: ON,
      extractText: async () => ({ text: " " }),
    });
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it("answers 400 for a form with no file", async () => {
    const form = new FormData();
    form.append("spectorModel", "auto");
    const req = new Request("http://localhost/api/checks", { method: "POST", body: form });
    expect(await parseCheckRequest(req, { env: ON, extractText: noExtract })).toMatchObject({
      ok: false,
      status: 400,
    });
  });

  it("answers 415 for any other body", async () => {
    const req = new Request("http://localhost/api/checks", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "See 347 U.S. 483.",
    });
    expect(await parseCheckRequest(req, { env: ON, extractText: noExtract })).toMatchObject({
      ok: false,
      status: 415,
    });
  });
});

describe("daily run cap", () => {
  it("allows up to the cap per UTC day, then refuses until the next day", async () => {
    const counter = memoryDailyRunCounter(2);
    const day = new Date("2026-12-06T10:00:00Z");
    expect(await counter.tryStart(day)).toBe(true);
    expect(await counter.tryStart(day)).toBe(true);
    expect(await counter.tryStart(day)).toBe(false);
    expect(await counter.tryStart(new Date("2026-12-07T00:00:01Z"))).toBe(true);
  });

  it("a cap of 0 refuses every run", async () => {
    expect(await memoryDailyRunCounter(0).tryStart(new Date())).toBe(false);
  });

  it("has the agreed copy", () => {
    expect(DAILY_CAP_COPY).toBe("Today's check limit has been reached. Try again tomorrow.");
  });
});

// ---------------------------------------------------------------------------------------------
// SSE

const ev = (
  seq: number,
  type: "step_started" | "run_completed" | "run_failed" = "step_started",
): RunEvent => {
  const base = { runId: "wrun_1", seq, at: "2026-12-06T10:00:00.000Z" };
  if (type === "run_completed") return { ...base, type, durationMs: 5 };
  if (type === "run_failed")
    return { ...base, type, error: "Something went wrong. Please try again." };
  return { ...base, type, step: "look_up" };
};

/** One workflow step's batch: JSON lines, written as a single stream chunk (R32). */
const batch = (...events: RunEvent[]) => events.map((e) => JSON.stringify(e)).join("\n");

async function* chunks(...items: unknown[]) {
  for (const item of items) yield item;
}

async function collect(gen: AsyncIterable<string>) {
  const out: string[] = [];
  for await (const s of gen) out.push(s);
  return out;
}

const seqsOf = (frames: string[]) => frames.map((f) => Number(/^id: (\d+)$/m.exec(f)![1]));

describe("sseFrame", () => {
  it("frames one event with its seq as the id and the event as JSON data", () => {
    const e = ev(7);
    expect(sseFrame(e)).toBe(`id: 7\ndata: ${JSON.stringify(e)}\n\n`);
  });
});

describe("resumeFrom", () => {
  const url = (q = "") => new URL(`http://localhost/api/checks/wrun_1/stream${q}`);

  it("starts at 0 by default", () => {
    expect(resumeFrom(url(), new Headers())).toBe(0);
  });

  it("starts at ?from", () => {
    expect(resumeFrom(url("?from=5"), new Headers())).toBe(5);
  });

  it("resumes after Last-Event-ID", () => {
    expect(resumeFrom(url(), new Headers({ "last-event-id": "9" }))).toBe(10);
  });

  it("takes the later of the two", () => {
    expect(resumeFrom(url("?from=3"), new Headers({ "last-event-id": "9" }))).toBe(10);
    expect(resumeFrom(url("?from=12"), new Headers({ "last-event-id": "9" }))).toBe(12);
  });

  it("is null for a value that isn't a whole number", () => {
    expect(resumeFrom(url("?from=-1"), new Headers())).toBeNull();
    expect(resumeFrom(url("?from=abc"), new Headers())).toBeNull();
    expect(resumeFrom(url("?from=1.5"), new Headers())).toBeNull();
    expect(resumeFrom(url(), new Headers({ "last-event-id": "x" }))).toBeNull();
  });
});

describe("eventsInChunk", () => {
  it("reads a batch of JSON lines, as text or bytes", () => {
    const text = batch(ev(0), ev(1));
    expect(eventsInChunk(text).map((e) => e.seq)).toEqual([0, 1]);
    expect(eventsInChunk(new TextEncoder().encode(text)).map((e) => e.seq)).toEqual([0, 1]);
  });

  it("skips lines that aren't RunEvents", () => {
    expect(
      eventsInChunk(`${JSON.stringify(ev(0))}\n{"nope":1}\nnot json\n`).map((e) => e.seq),
    ).toEqual([0]);
  });
});

describe("sseFrames", () => {
  it("streams every event in order and ends at run_completed", async () => {
    const frames = await collect(
      sseFrames(chunks(batch(ev(0), ev(1)), batch(ev(2), ev(3, "run_completed")), batch(ev(4))), 0),
    );
    expect(seqsOf(frames)).toEqual([0, 1, 2, 3]);
  });

  it("ends at run_failed", async () => {
    const frames = await collect(
      sseFrames(chunks(batch(ev(0), ev(1, "run_failed")), batch(ev(2))), 0),
    );
    expect(seqsOf(frames)).toEqual([0, 1]);
  });

  it("resumes from a seq without repeating earlier events", async () => {
    const frames = await collect(
      sseFrames(chunks(batch(ev(0), ev(1), ev(2)), batch(ev(3), ev(4), ev(5, "run_completed"))), 2),
    );
    expect(seqsOf(frames)).toEqual([2, 3, 4, 5]);
  });

  it("drops a retried step's repeated batch (same seqs), keeping the first attempt whole", async () => {
    const first = batch(ev(2), ev(3));
    const retried = batch(
      { ...ev(2), at: "2026-12-06T10:00:09.000Z" },
      { ...ev(3), at: "2026-12-06T10:00:09.000Z" },
    );
    const frames = await collect(
      sseFrames(chunks(batch(ev(0), ev(1)), first, retried, batch(ev(4, "run_completed"))), 0),
    );
    expect(seqsOf(frames)).toEqual([0, 1, 2, 3, 4]);
    expect(frames[2]).toContain('"at":"2026-12-06T10:00:00.000Z"');
  });

  it("ends when the stream ends, even without a terminal event", async () => {
    expect(seqsOf(await collect(sseFrames(chunks(batch(ev(0))), 0)))).toEqual([0]);
  });
});

describe("streamResponse", () => {
  /** A run stream holding `items`; `open` leaves it unclosed, as a run that failed may. */
  const stream = (
    items: string[],
    opts: { open?: boolean; later?: string[]; laterMs?: number } = {},
  ) => {
    let tail = items.length - 1;
    const s = new ReadableStream<string>({
      start(c) {
        for (const i of items) c.enqueue(i);
        if (opts.later) {
          setTimeout(() => {
            for (const i of opts.later!) c.enqueue(i);
            tail += opts.later!.length;
          }, opts.laterMs ?? 5);
        }
        if (!opts.open) c.close();
      },
    });
    return Object.assign(s, { getTailIndex: async () => tail });
  };
  const done = batch(ev(0), ev(1), ev(2, "run_completed"));

  it("a finished run sends what is left, then ends", async () => {
    const res = await streamResponse({
      from: 1,
      status: async () => "completed",
      open: () => stream([done]),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(seqsOf((await res.text()).split("\n\n").filter(Boolean))).toEqual([1, 2]);
  });

  it("answers 204 to a reconnect after the run finished, so EventSource stops retrying", async () => {
    const res = await streamResponse({
      from: 3,
      status: async () => "completed",
      open: () => stream([done]),
    });
    expect(res.status).toBe(204);
  });

  it("a run that failed without writing run_failed: sends what exists, then 204 on reconnect", async () => {
    const partial = batch(ev(0), ev(1));
    const first = await streamResponse({
      from: 0,
      status: async () => "failed",
      open: () => stream([partial], { open: true }),
    });
    expect(seqsOf((await first.text()).split("\n\n").filter(Boolean))).toEqual([0, 1]);
    const again = await streamResponse({
      from: 2,
      status: async () => "failed",
      open: () => stream([partial], { open: true }),
    });
    expect(again.status).toBe(204);
  });

  it("a running run streams until its terminal event", async () => {
    const res = await streamResponse({
      from: 0,
      status: async () => "running",
      open: () => stream([batch(ev(0)), batch(ev(1, "run_failed")), batch(ev(2))]),
    });
    expect(res.status).toBe(200);
    expect(seqsOf((await res.text()).split("\n\n").filter(Boolean))).toEqual([0, 1]);
  });

  it("a finished run whose stream was never written or closed answers 204, without hanging", async () => {
    const res = await streamResponse({
      from: 0,
      status: async () => "failed",
      open: () => stream([], { open: true }),
    });
    expect(res.status).toBe(204);
  });

  it("a running run that fails without closing its stream: the response still ends", async () => {
    let status = "running";
    const res = await streamResponse({
      from: 0,
      pollMs: 5,
      status: async () => status,
      open: () => stream([batch(ev(0))], { open: true, later: [batch(ev(1))], laterMs: 5 }),
    });
    setTimeout(() => {
      status = "failed";
    }, 20);
    expect(seqsOf((await res.text()).split("\n\n").filter(Boolean))).toEqual([0, 1]);
  });

  it("a running run that goes quiet sends a named ping, so the client can tell a stall from a quiet run", async () => {
    const res = await streamResponse({
      from: 0,
      pingMs: 10,
      status: async () => "running",
      open: () =>
        stream([batch(ev(0))], { open: true, later: [batch(ev(1, "run_completed"))], laterMs: 60 }),
    });
    const frames = (await res.text()).split("\n\n").filter(Boolean);
    const pings = frames.filter((f) => f === PING_FRAME.trim());
    expect(pings.length).toBeGreaterThan(0);
    // Pings carry no id, so they never move Last-Event-ID, and the events are unchanged.
    expect(PING_FRAME).not.toMatch(/^id:/m);
    expect(PING_FRAME).toMatch(/^event: ping$/m);
    expect(seqsOf(frames.filter((f) => f !== PING_FRAME.trim()))).toEqual([0, 1]);
  });

  it("a finished run's answer has no pings", async () => {
    const res = await streamResponse({
      from: 0,
      pingMs: 1,
      status: async () => "completed",
      open: () => stream([done]),
    });
    expect(await res.text()).not.toContain("event: ping");
  });
});

describe("retired model names never reach the browser", () => {
  const started = (fields: Record<string, unknown>): RunEvent =>
    ({
      runId: "wrun_1",
      seq: 0,
      at: "2026-12-06T10:00:00.000Z",
      type: "run_started",
      task: "Check citations",
      ...fields,
    }) as RunEvent;
  const streamed = async (first: RunEvent) => {
    const frames = await collect(sseFrames(chunks(batch(first, ev(1, "run_completed"))), 0));
    return frames.join("");
  };
  const viewOf = (body: string) =>
    reduceRun(
      body
        .split("\n")
        .filter((l) => l.startsWith("data: "))
        .map((l) => RunEvent.parse(JSON.parse(l.slice(6)))),
    );

  it("a Thorough check's run_started carries the mode and no model name", async () => {
    const body = await streamed(started({ spectorModel: "anton-3", mode: "thorough" }));
    expect(body).not.toMatch(/anton|fyse|lyxe|sylis|spectorModel/i);
    const view = viewOf(body);
    expect(view.mode).toBe("thorough");
    expect(MODE_LABELS[view.mode!]).toBe("Thorough");
  });

  it("an older run with no mode gets the mode its model stood for", async () => {
    const thorough = await streamed(started({ spectorModel: "anton-3" }));
    expect(thorough).not.toMatch(/anton|spectorModel/i);
    expect(viewOf(thorough).mode).toBe("thorough");
    const quick = await streamed(started({ spectorModel: "fyse" }));
    expect(quick).not.toMatch(/fyse|spectorModel/i);
    expect(viewOf(quick).mode).toBe("quick");
  });

  it("sseFrame strips the field from run_started and leaves other events alone", () => {
    expect(sseFrame(started({ spectorModel: "lyxe", mode: "quick" }))).not.toMatch(
      /lyxe|spectorModel/i,
    );
    const e = ev(3);
    expect(sseFrame(e)).toBe(`id: 3\ndata: ${JSON.stringify(e)}\n\n`);
  });
});

// ---------------------------------------------------------------------------------------------
// Stop a check (N7)

describe("a cancelled run's stream", () => {
  const AT = "2026-12-06T10:05:00.000Z";
  const open = (items: string[], tail = items.length - 1) =>
    Object.assign(
      new ReadableStream<string>({
        start(c) {
          for (const i of items) c.enqueue(i);
          c.close();
        },
      }),
      { getTailIndex: async () => tail },
    );
  const base = {
    status: async () => "cancelled",
    completedAt: async () => new Date(AT),
    runId: "wrun_1",
  };
  const frames = async (res: Response) => (await res.text()).split("\n\n").filter(Boolean);
  const dataOf = (frame: string) => JSON.parse(/^data: (.*)$/m.exec(frame)![1]!);

  it("ends with exactly one run_stopped at the next seq, dated by the run's completedAt", async () => {
    const res = await streamResponse({
      ...base,
      from: 0,
      open: () => open([batch(ev(0), ev(1), ev(2))]),
    });
    expect(res.status).toBe(200);
    const out = await frames(res);
    expect(seqsOf(out)).toEqual([0, 1, 2, 3]);
    expect(dataOf(out[3]!)).toEqual({ runId: "wrun_1", seq: 3, at: AT, type: "run_stopped" });
    expect(out.filter((f) => f.includes("run_stopped"))).toHaveLength(1);
  });

  it("counts events before the resume point: the stop's seq is the highest seq read plus one", async () => {
    const out = await frames(
      await streamResponse({ ...base, from: 3, open: () => open([batch(ev(0), ev(1), ev(2))]) }),
    );
    expect(seqsOf(out)).toEqual([3]);
    expect(out[0]).toContain('"type":"run_stopped"');
  });

  it("a retried step's repeated seqs do not move the stop's seq", async () => {
    const out = await frames(
      await streamResponse({
        ...base,
        from: 0,
        open: () => open([batch(ev(0), ev(1)), batch(ev(1), ev(0))]),
      }),
    );
    expect(seqsOf(out)).toEqual([0, 1, 2]);
  });

  it("a run cancelled before it wrote anything stops at seq 0", async () => {
    const out = await frames(await streamResponse({ ...base, from: 0, open: () => open([], -1) }));
    expect(seqsOf(out)).toEqual([0]);
  });

  it("a resume past the stop's seq gets 204, so EventSource stops retrying", async () => {
    const res = await streamResponse({
      ...base,
      from: 4,
      open: () => open([batch(ev(0), ev(1), ev(2))]),
    });
    expect(res.status).toBe(204);
  });

  it("dates the stop by the last event, then now, when the run has no completedAt", async () => {
    const out = await frames(
      await streamResponse({
        ...base,
        completedAt: async () => undefined,
        from: 0,
        open: () => open([batch(ev(0))]),
      }),
    );
    expect(dataOf(out[1]!).at).toBe("2026-12-06T10:00:00.000Z");
  });

  it("a resume past the stop's seq answers 204 however the stop is dated or the run's events were written", async () => {
    // No completedAt, a completedAt that throws, no events at all, and a resume far past the end.
    const variants = [
      { completedAt: async () => undefined, items: [batch(ev(0), ev(1))], from: 2 + 1 },
      {
        completedAt: async () => Promise.reject(new Error("world")),
        items: [batch(ev(0), ev(1))],
        from: 3,
      },
      { completedAt: async () => new Date(AT), items: [] as string[], from: 1 },
      { completedAt: async () => new Date(AT), items: [batch(ev(0))], from: 50 },
    ];
    for (const v of variants) {
      const res = await streamResponse({
        ...base,
        completedAt: v.completedAt,
        from: v.from,
        open: () => open(v.items, v.items.length - 1),
      });
      expect(res.status).toBe(204);
    }
  });

  it("a run that already wrote its own terminal event gets no run_stopped after it", async () => {
    const out = await frames(
      await streamResponse({
        ...base,
        from: 0,
        open: () => open([batch(ev(0), ev(1, "run_completed"))]),
      }),
    );
    expect(seqsOf(out)).toEqual([0, 1]);
    expect(out.join("")).not.toContain("run_stopped");
  });

  it("a chunk written after the cancel was seen is not sent after run_stopped, and none is waited for", async () => {
    let status = "running";
    let tail = 0;
    let controller!: ReadableStreamDefaultController<string>;
    const s = Object.assign(
      new ReadableStream<string>({
        start(c) {
          controller = c;
          c.enqueue(batch(ev(0)));
        },
      }),
      { getTailIndex: async () => tail },
    );
    const res = await streamResponse({
      ...base,
      from: 0,
      pollMs: 5,
      status: async () => status,
      open: () => s,
    });
    setTimeout(() => {
      status = "cancelled";
    }, 15);
    // The step that was in flight writes its batch after the cancel was seen.
    setTimeout(() => {
      tail = 1;
      try {
        controller.enqueue(batch(ev(1)));
      } catch {
        // The reader has already stopped reading: the chunk is never read, which is the point.
      }
    }, 80);
    const out = await frames(res);
    expect(seqsOf(out)).toEqual([0, 1]);
    expect(dataOf(out[1]!).type).toBe("run_stopped");
  });

  it("sends nothing of any provider or model", async () => {
    const res = await streamResponse({ ...base, from: 0, open: () => open([batch(ev(0))]) });
    expect(await res.text()).not.toMatch(/anthropic|claude|gemini|openai|gpt/i);
  });
});
