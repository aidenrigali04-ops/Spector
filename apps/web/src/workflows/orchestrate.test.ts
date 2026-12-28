import type { CitationWork, PendingTreatment } from "@spector/brain";
import type { RunEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { sseFrames } from "@/lib/checks-server";
import { runCiteCheckSteps, type CiteCheckInput, type CiteCheckSteps, type StepResult } from "./orchestrate";
import { batchChunk, type CarriedTreatment } from "./plan";

/**
 * A fake step runner with the Workflow SDK's semantics that matter here: a step may run more than once, but
 * only one attempt's result is recorded and returned to the workflow; side effects of other attempts
 * (writes) still happen.
 */

const INPUT: CiteCheckInput = {
  documentName: "brief.txt",
  text: "See 347 U.S. 483.",
  spectorModel: "fyse",
  maxCitations: 150,
  treatmentWaitCapSeconds: 600,
  today: "2026-12-06",
};

/** `n` events from `seq`; `attempt` is stamped into each, so a mix of attempts is visible. */
function events(seq: number, n: number, attempt: number): RunEvent[] {
  return Array.from({ length: n }, (_, i) => ({
    runId: "wrun_1",
    seq: seq + i,
    at: `2026-12-06T10:00:0${attempt}.000Z`,
    type: "step_completed" as const,
    step: "look_up" as const,
    durationMs: attempt,
  }));
}

const ok = <T>(seq: number, evs: RunEvent[], value: T): StepResult<T> => ({
  ok: true,
  nextSeq: seq + evs.length,
  events: evs,
  value,
});

/**
 * Runs `fn` as a retried step: attempt 1 runs (its result is lost, as when the process dies before the
 * result is recorded), attempt 2's result is the recorded one.
 */
const retried =
  <A extends unknown[], R>(fn: (attempt: number, ...args: A) => Promise<R>) =>
  async (...args: A): Promise<R> => {
    await fn(1, ...args);
    return fn(2, ...args);
  };

interface Harness {
  steps: CiteCheckSteps;
  stream: string[];
  failCalls: number;
  checkBatchCarry: CarriedTreatment[];
}

function harness(over: Partial<CiteCheckSteps> = {}, opts: { emitWritesTwice?: boolean } = {}): Harness {
  const h: Harness = { stream: [], failCalls: 0, checkBatchCarry: [], steps: undefined as never };
  // Attempt 1 of every stage produces one more event than attempt 2: a different count and nextSeq.
  const n = (attempt: number, base: number) => base + (attempt === 1 ? 1 : 0);
  const work = [[{}], [{}]] as unknown as CitationWork[][];
  h.steps = {
    start: retried(async (a, _ctx, seq) => ok(seq, events(seq, n(a, 1), a), { startedAt: 0 })),
    find: retried(async (a, _ctx, seq) => ok(seq, events(seq, n(a, 3), a), [])),
    lookUp: retried(async (a, _ctx, seq) => ok(seq, events(seq, n(a, 2), a), work)),
    checkBatch: retried(async (a, _ctx, seq, _work, carried: CarriedTreatment) => {
      if (a === 2) h.checkBatchCarry.push(carried);
      const key = `case-${h.checkBatchCarry.length}`;
      return ok(seq, events(seq, n(a, 4), a), {
        pendingTreatment: [] as PendingTreatment[],
        settled: { [key]: { result: { kind: "treatment", outcome: "pass", performedBy: "treatment_graph", reason: "r" } } },
      });
    }),
    treatment: async () => {
      throw new Error("no treatment expected");
    },
    finish: retried(async (a, ctx, seq) =>
      ok(seq, [{ runId: ctx.runId, seq, at: `2026-12-06T10:00:0${a}.000Z`, type: "run_completed", durationMs: a }], null),
    ),
    fail: async (ctx, seq, error) => {
      h.failCalls += 1;
      return [{ runId: ctx.runId, seq, at: "2026-12-06T10:00:09.000Z", type: "run_failed", error: error ?? "generic" }];
    },
    // A retried emit: the first attempt writes, then dies before its result is recorded; the retry writes again.
    emit: async (evs) => {
      if (evs.length === 0) return;
      h.stream.push(batchChunk(evs));
      if (opts.emitWritesTwice) h.stream.push(batchChunk(evs));
    },
    sleep: async () => undefined,
    now: () => 0,
    ...over,
  };
  return h;
}

async function read(stream: string[], from = 0): Promise<RunEvent[]> {
  async function* chunks() {
    yield* stream;
  }
  const out: RunEvent[] = [];
  for await (const frame of sseFrames(chunks(), from)) out.push(JSON.parse(/^data: (.*)$/m.exec(frame)![1]!));
  return out;
}

describe("the run's mode", () => {
  it("reaches every step's context with the profile it runs, and is left out when the input has none", async () => {
    const seen: Array<{ mode?: string; spectorModel: string }> = [];
    const h = harness({
      start: async (ctx, seq) => {
        seen.push({ mode: ctx.mode, spectorModel: ctx.spectorModel });
        return ok(seq, events(seq, 1, 2), { startedAt: 0 });
      },
    });
    await runCiteCheckSteps({ ...INPUT, mode: "thorough", spectorModel: "anton-3" }, "wrun_1", h.steps);
    await runCiteCheckSteps(INPUT, "wrun_1", harness({ start: h.steps.start }).steps);
    expect(seen).toEqual([{ mode: "thorough", spectorModel: "anton-3" }, { mode: undefined, spectorModel: "fyse" }]);
  });
});

describe("R32: replay-safe emission", () => {
  it("a retried stage whose attempts differ never mixes attempts or overlaps seqs", async () => {
    const h = harness({}, { emitWritesTwice: true });
    expect(await runCiteCheckSteps(INPUT, "wrun_1", h.steps)).toEqual({ status: "completed" });

    const seen = await read(h.stream);
    // start 1 + find 3 + lookUp 2 + two batches of 4 + run_completed = 15, seqs 0..14 exactly once.
    expect(seen.map((e) => e.seq)).toEqual(Array.from({ length: 15 }, (_, i) => i));
    // Every event is from the recorded attempt (2); attempt 1's never reached the stream.
    expect(seen.every((e) => ("durationMs" in e ? e.durationMs === 2 : true))).toBe(true);
    expect(h.stream.join("\n")).not.toContain('"durationMs":1');
    expect(seen.at(-1)!.type).toBe("run_completed");
  });

  it("a retried emit writes byte-identical chunks, so readers see each event once", async () => {
    const h = harness({}, { emitWritesTwice: true });
    await runCiteCheckSteps(INPUT, "wrun_1", h.steps);
    for (let i = 0; i < h.stream.length; i += 2) expect(h.stream[i]).toBe(h.stream[i + 1]);
    const seen = await read(h.stream);
    expect(new Set(seen.map((e) => e.seq)).size).toBe(seen.length);
  });

  it("a reconnect from seq 5 resumes without duplicates", async () => {
    const h = harness({}, { emitWritesTwice: true });
    await runCiteCheckSteps(INPUT, "wrun_1", h.steps);
    expect((await read(h.stream, 5)).map((e) => e.seq)).toEqual(Array.from({ length: 10 }, (_, i) => i + 5));
  });

  it("R33: the second batch gets the first batch's settled treatment", async () => {
    const h = harness();
    await runCiteCheckSteps(INPUT, "wrun_1", h.steps);
    expect(h.checkBatchCarry).toHaveLength(2);
    expect(Object.keys(h.checkBatchCarry[0]!)).toEqual([]);
    expect(Object.keys(h.checkBatchCarry[1]!)).toEqual(["case-1"]);
  });
});

describe("a wait on a source's request limit", () => {
  const T0 = Date.parse("2026-12-06T10:00:00.000Z");
  const waiting = (retryAt: string, sleeps: Date[]) => {
    let batches = 0;
    let clock = T0;
    return harness({
      now: () => clock,
      sleep: async (until) => {
        sleeps.push(until);
        clock = until.getTime();
      },
      checkBatch: async (_ctx, seq) => {
        batches += 1;
        const pendingTreatment = (batches === 1 ? [{ id: "c1", retryAt }] : []) as unknown as PendingTreatment[];
        return ok(seq, events(seq, 1, 1), { pendingTreatment, settled: {} });
      },
      treatment: async (_ctx, seq) => ok(seq, events(seq, 1, 1), { pendingTreatment: [], settled: {} }),
    });
  };

  it("says it is waiting, and until when, before it sleeps", async () => {
    const sleeps: Date[] = [];
    const h = waiting("2026-12-06T10:01:00.000Z", sleeps);
    expect(await runCiteCheckSteps(INPUT, "wrun_1", h.steps)).toEqual({ status: "completed" });
    const all = await read(h.stream);
    const wait = all.find((e) => e.type === "source_waiting");
    expect(wait).toMatchObject({ until: "2026-12-06T10:01:00.000Z", citations: 1, at: "2026-12-06T10:00:00.000Z" });
    expect(sleeps.map((d) => d.toISOString())).toEqual(["2026-12-06T10:01:00.000Z"]);
    // The seq stays monotonic around the extra event.
    expect(all.map((e) => e.seq)).toEqual(all.map((_, i) => i));
  });

  it("does not hold the run when the source is limiting past the cap: no wait, no waiting event", async () => {
    const sleeps: Date[] = [];
    const h = waiting("2026-12-06T11:00:00.000Z", sleeps);
    expect(await runCiteCheckSteps(INPUT, "wrun_1", h.steps)).toEqual({ status: "completed" });
    expect(sleeps).toEqual([]);
    expect((await read(h.stream)).some((e) => e.type === "source_waiting")).toBe(false);
  });
});

describe("the terminal event is never dropped", () => {
  it("a stage that reports a failure ends the run with run_failed after everything written", async () => {
    const h = harness({ find: async () => ({ ok: false, error: "Spector is not fully configured yet." }) });
    expect(await runCiteCheckSteps(INPUT, "wrun_1", h.steps)).toEqual({ status: "failed" });
    const seen = await read(h.stream);
    expect(seen.map((e) => e.type)).toEqual(["step_completed", "run_failed"]);
    expect(seen.at(-1)).toMatchObject({ seq: 1, error: "Spector is not fully configured yet." });
  });

  it("an emit that wrote its batch and then failed for good: run_failed comes after that batch", async () => {
    let calls = 0;
    const h: Harness = harness();
    const write = h.steps.emit;
    h.steps.emit = async (evs) => {
      calls += 1;
      await write(evs);
      if (calls === 3) throw new Error("upstream said: 10.0.0.3 refused"); // lookUp's batch, after writing
    };
    expect(await runCiteCheckSteps(INPUT, "wrun_1", h.steps)).toEqual({ status: "failed" });
    const seen = await read(h.stream);
    expect(seen.map((e) => e.seq)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(seen.at(-1)).toMatchObject({ type: "run_failed", error: "generic" });
    expect(JSON.stringify(seen)).not.toContain("10.0.0.3");
  });

  it("if failing the run throws, the fail step is not called again and the run fails", async () => {
    const h = harness({ find: async () => ({ ok: false, error: "x" }) });
    h.steps.fail = async () => {
      h.failCalls += 1;
      throw new Error("stream down");
    };
    await expect(runCiteCheckSteps(INPUT, "wrun_1", h.steps)).rejects.toThrow("stream down");
    expect(h.failCalls).toBe(1);
  });
});

describe("a look-up a source was limiting", () => {
  const T0 = Date.parse("2026-12-06T10:00:00.000Z");
  const work = [[{}], [{}]] as unknown as CitationWork[][];
  /** Every look-up reports `retry` until `settleOn`, then nothing to retry. Attempts are stamped into events. */
  const limited = (retryAt: string, settleOn: number, sleeps: Date[], calls: number[], unchecked?: number[]) => {
    let clock = T0;
    return harness({
      now: () => clock,
      sleep: async (until) => {
        sleeps.push(until);
        clock = until.getTime();
      },
      lookUp: async (_ctx, seq) => {
        calls.push(seq);
        const retry = calls.length < settleOn ? { retryAt, citations: 2 } : null;
        // Each attempt leaves one fewer unchecked, unless `unchecked` says otherwise.
        const left = unchecked?.[calls.length - 1] ?? Math.max(0, 5 - calls.length);
        return ok(seq, events(seq, 2, calls.length), { batches: work, retry, unchecked: left });
      },
    });
  };

  it("keeps the first attempt, renumbered past the waiting event, when asking again left no fewer unchecked", async () => {
    const sleeps: Date[] = [];
    const calls: number[] = [];
    const h = limited("2026-12-06T10:01:00.000Z", 99, sleeps, calls, [3, 3, 0]);
    expect(await runCiteCheckSteps(INPUT, "wrun_1", h.steps)).toEqual({ status: "completed" });
    // The second attempt was no better, so there is no third, and the first attempt's events are the ones written.
    expect(calls).toHaveLength(2);
    const all = await read(h.stream);
    expect(all.map((e) => e.seq)).toEqual(all.map((_, i) => i));
    const lookUps = all.filter((e) => e.type === "step_completed" && e.step === "look_up" && e.durationMs <= 2 && e.at.endsWith(":01.000Z"));
    expect(lookUps).toHaveLength(2);
    expect(all.findIndex((e) => e.type === "source_waiting")).toBeLessThan(all.indexOf(lookUps[0]!));
  });

  it("keeps the first attempt when asking again fails outright", async () => {
    let n = 0;
    const h = harness({
      lookUp: async (_ctx, seq) => {
        n += 1;
        if (n > 1) return { ok: false, error: "The look-up failed." };
        return ok(seq, events(seq, 2, 1), { batches: work, retry: { retryAt: "2026-12-06T09:00:00.000Z", citations: 1 }, unchecked: 1 });
      },
    });
    expect(await runCiteCheckSteps(INPUT, "wrun_1", h.steps)).toEqual({ status: "completed" });
    expect(h.failCalls).toBe(0);
  });

  it("waits, asks again, and writes only the attempt it keeps", async () => {
    const sleeps: Date[] = [];
    const calls: number[] = [];
    const h = limited("2026-12-06T10:01:00.000Z", 2, sleeps, calls);
    expect(await runCiteCheckSteps(INPUT, "wrun_1", h.steps)).toEqual({ status: "completed" });
    const all = await read(h.stream);
    expect(sleeps.map((d) => d.toISOString())).toEqual(["2026-12-06T10:01:00.000Z"]);
    expect(all.find((e) => e.type === "source_waiting")).toMatchObject({ until: "2026-12-06T10:01:00.000Z", citations: 2 });
    // The dropped attempt's events (stamped 1 ms) never reach the stream; the kept one's (2 ms) do, once.
    const lookUps = all.filter((e) => e.type === "step_completed" && e.step === "look_up" && e.at.startsWith("2026-12-06T10:00:0"));
    expect(lookUps.filter((e) => e.type === "step_completed" && e.durationMs === 1)).toEqual([]);
    expect(all.map((e) => e.seq)).toEqual(all.map((_, i) => i));
    expect(calls).toHaveLength(2);
  });

  it("stops asking after three attempts and goes on with what it has", async () => {
    const sleeps: Date[] = [];
    const calls: number[] = [];
    const h = limited("2026-12-06T10:00:30.000Z", 99, sleeps, calls);
    expect(await runCiteCheckSteps(INPUT, "wrun_1", h.steps)).toEqual({ status: "completed" });
    expect(calls).toHaveLength(3);
    const all = await read(h.stream);
    expect(all.map((e) => e.seq)).toEqual(all.map((_, i) => i));
    expect(all.at(-1)?.type).toBe("run_completed");
  });

  it("does not wait when the source is limiting past the cap", async () => {
    const sleeps: Date[] = [];
    const calls: number[] = [];
    const h = limited("2026-12-06T11:00:00.000Z", 99, sleeps, calls);
    expect(await runCiteCheckSteps(INPUT, "wrun_1", h.steps)).toEqual({ status: "completed" });
    expect(sleeps).toEqual([]);
    expect(calls).toHaveLength(1);
    expect((await read(h.stream)).some((e) => e.type === "source_waiting")).toBe(false);
  });

  it("replays a look-up recorded by an older deploy (a bare list) as nothing to retry", async () => {
    const h = harness();
    expect(await runCiteCheckSteps(INPUT, "wrun_1", h.steps)).toEqual({ status: "completed" });
    expect(h.checkBatchCarry).toHaveLength(2);
  });
});
