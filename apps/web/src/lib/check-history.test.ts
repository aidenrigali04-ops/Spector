import { describe, expect, it, vi } from "vitest";
import { RunEvent, type RunEventInput } from "@spector/core";

vi.mock("workflow/api", () => ({ getRun: vi.fn() }));

const { GONE_AFTER_MS, reconcile, settlementFrom } = await import("./check-history");
const { memoryCheckStore } = await import("./check-store/memory");

const NOW = new Date("2026-12-06T12:00:00.000Z");
const LAST = "2026-12-06T10:00:04.000Z";

function log(inputs: RunEventInput[]): RunEvent[] {
  return inputs.map((e, seq) =>
    RunEvent.parse({ ...e, runId: "wrun_1", seq, at: seq === inputs.length - 1 ? LAST : "2026-12-06T10:00:00.000Z" }),
  );
}

const started: RunEventInput = { type: "run_started", task: "t", spectorModel: "auto", mode: "quick" };
const twoFound: RunEventInput[] = [
  started,
  { type: "citation_extracted", citationId: "c0", rawText: "1 U.S. 1" },
  { type: "citation_extracted", citationId: "c1", rawText: "2 U.S. 2" },
  { type: "badge_assigned", citationId: "c0", badge: "verified" },
];
const completed = log([...twoFound, { type: "badge_assigned", citationId: "c1", badge: "verified" }, { type: "run_completed", durationMs: 4 }]);
const partial = log(twoFound);
const failed = log([...twoFound, { type: "run_failed", error: "boom" }]);

const zero = { Verified: 0, "Needs review": 0, "Not found": 0, Mismatch: 0, Unchecked: 0, "Not finished": 0 };

describe("settlementFrom", () => {
  it("is null while the run is pending or running", () => {
    expect(settlementFrom("pending", partial, NOW)).toBeNull();
    expect(settlementFrom("running", partial, NOW)).toBeNull();
  });

  it("completed with run_completed: finished, dated by the last event", () => {
    expect(settlementFrom("completed", completed, NOW)).toEqual({
      state: "finished",
      finishedAt: LAST,
      counts: { ...zero, Verified: 2 },
      summary: "2 citations: 2 verified · checked Dec 6, 2026",
    });
  });

  it("completed without run_completed: not finished", () => {
    expect(settlementFrom("completed", partial, NOW)).toMatchObject({
      state: "not_finished",
      counts: { ...zero, Verified: 1, "Not finished": 1 },
      summary: "2 citations: 1 not finished, 1 verified",
    });
  });

  it("failed: not finished", () => {
    expect(settlementFrom("failed", failed, NOW)).toMatchObject({
      state: "not_finished",
      finishedAt: LAST,
      counts: { ...zero, Verified: 1, "Not finished": 1 },
    });
  });

  it("cancelled: stopped, counted as if run_stopped came last", () => {
    expect(settlementFrom("cancelled", partial, NOW)).toEqual({
      state: "stopped",
      finishedAt: LAST,
      counts: { ...zero, Verified: 1, "Not finished": 1 },
      summary: "2 citations: 1 not finished, 1 verified",
    });
  });

  it("dates a run with no events now", () => {
    expect(settlementFrom("failed", [], NOW)).toMatchObject({ state: "not_finished", finishedAt: NOW.toISOString(), counts: zero });
  });
});

describe("reconcile", () => {
  const add = async () => {
    const store = memoryCheckStore();
    await store.add({ id: "wrun_1", documentName: "brief.pdf", pasted: false, mode: "quick", startedAt: "2026-12-06T10:00:00.000Z", ownerId: null });
    return { store, record: (await store.get("wrun_1"))! };
  };

  it("settles a cancelled run to stopped, with counts", async () => {
    const { store, record } = await add();
    const settled = await reconcile(store, record, { status: async () => "cancelled", events: async () => partial });
    expect(settled).toMatchObject({ state: "stopped", counts: { ...zero, Verified: 1, "Not finished": 1 } });
    expect((await store.get("wrun_1"))?.state).toBe("stopped");
  });

  const gone = { status: async () => null, events: async () => null };
  const minutesAfterStart = (m: number) => new Date(Date.parse("2026-12-06T10:00:00.000Z") + m * 60_000);

  it("settles a cancelled run's row by the run's completion time, as the stop route does", async () => {
    const store = memoryCheckStore();
    await store.add({ id: "wrun_1", documentName: "a.pdf", pasted: false, mode: "quick", startedAt: "2026-12-06T09:59:00.000Z", ownerId: null });
    const runs = {
      status: async () => "cancelled",
      events: async () => partial,
      completedAt: async () => new Date("2026-12-06T10:05:00.000Z"),
    };
    const record = await reconcile(store, (await store.get("wrun_1"))!, runs, NOW);
    expect(record).toMatchObject({ state: "stopped", finishedAt: "2026-12-06T10:05:00.000Z" });
  });

  it("a cancelled run with no completion time is dated by its last event", async () => {
    const store = memoryCheckStore();
    await store.add({ id: "wrun_1", documentName: "a.pdf", pasted: false, mode: "quick", startedAt: "2026-12-06T09:59:00.000Z", ownerId: null });
    const runs = { status: async () => "cancelled", events: async () => partial };
    expect((await reconcile(store, (await store.get("wrun_1"))!, runs, NOW)).finishedAt).toBe(LAST);
  });

  it("settles a run gone from the world for more than ten minutes to not finished, with no finish time", async () => {
    const { store, record } = await add();
    const settled = await reconcile(store, record, gone, minutesAfterStart(GONE_AFTER_MS / 60_000 + 1));
    expect(settled).toMatchObject({ state: "not_finished", finishedAt: null, counts: zero, summary: "" });
    expect((await store.get("wrun_1"))?.state).toBe("not_finished");
  });

  it("keeps a younger check whose run can't be seen running", async () => {
    const { store, record } = await add();
    const result = await reconcile(store, record, gone, minutesAfterStart(GONE_AFTER_MS / 60_000 - 1));
    expect(result.state).toBe("running");
    expect((await store.get("wrun_1"))?.state).toBe("running");
  });

  it("keeps a check with an unreadable start time running when its run can't be seen", async () => {
    const store = memoryCheckStore();
    await store.add({ id: "wrun_nan", documentName: "a.pdf", pasted: false, mode: "quick", startedAt: "not a date", ownerId: null });
    const record = (await store.get("wrun_nan"))!;
    expect((await reconcile(store, record, gone, minutesAfterStart(600))).state).toBe("running");
    expect((await store.get("wrun_nan"))?.state).toBe("running");
  });

  it("corrects a gone check once its run turns up finished, and never after that", async () => {
    const { store, record } = await add();
    const late = minutesAfterStart(60);
    const settledGone = await reconcile(store, record, gone, late);
    const found = await reconcile(store, settledGone, { status: async () => "completed", events: async () => completed }, late);
    expect(found).toMatchObject({ state: "finished", finishedAt: LAST, counts: { ...zero, Verified: 2 } });
    const status = vi.fn(async () => null);
    expect(await reconcile(store, found, { status, events: async () => null }, late)).toEqual(found);
    expect(status).not.toHaveBeenCalled();
    expect((await store.get("wrun_1"))?.state).toBe("finished");
  });

  it("leaves a gone check as it is while its run is still missing or still going", async () => {
    const { store, record } = await add();
    const late = minutesAfterStart(60);
    const settledGone = await reconcile(store, record, gone, late);
    expect(await reconcile(store, settledGone, gone, late)).toEqual(settledGone);
    expect(await reconcile(store, settledGone, { status: async () => "running", events: async () => partial }, late)).toEqual(settledGone);
  });

  it("leaves a running run, and a settled record, as they are", async () => {
    const { store, record } = await add();
    const events = vi.fn(async () => partial);
    expect(await reconcile(store, record, { status: async () => "running", events })).toEqual(record);
    expect(events).not.toHaveBeenCalled();
    await store.settle("wrun_1", { state: "finished", finishedAt: LAST, counts: zero, summary: "x" });
    const settled = (await store.get("wrun_1"))!;
    const status = vi.fn(async () => "cancelled");
    expect(await reconcile(store, settled, { status, events })).toEqual(settled);
    expect(status).not.toHaveBeenCalled();
  });

  it("keeps the record running when the world can't be asked", async () => {
    const { store, record } = await add();
    const result = await reconcile(store, record, {
      status: async () => {
        throw new Error("world down");
      },
      events: async () => null,
    });
    expect(result.state).toBe("running");
  });
});
