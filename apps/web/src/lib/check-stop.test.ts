import { RunEvent } from "@spector/core";
import { describe, expect, it, vi } from "vitest";

vi.mock("workflow/api", () => ({ getRun: vi.fn() }));

const { memoryCheckStore } = await import("./check-store/memory");
const { stopCheck } = await import("./check-stop");
const { ALREADY_FINISHED_COPY, STOP_REASON } = await import("./checks-server");

describe("stopCheck", () => {
  const zero = { Verified: 0, "Needs review": 0, "Not found": 0, Mismatch: 0, Unchecked: 0, "Not finished": 0 };
  const NOW = new Date("2026-12-06T12:00:00.000Z");
  const evs = (): RunEvent[] => [
    RunEvent.parse({ runId: "wrun_1", seq: 0, at: "2026-12-06T10:00:00.000Z", type: "run_started", task: "t", spectorModel: "auto", mode: "quick" }),
    RunEvent.parse({ runId: "wrun_1", seq: 1, at: "2026-12-06T10:00:01.000Z", type: "citation_extracted", citationId: "c0", rawText: "1 U.S. 1" }),
  ];

  /** A world holding run `wrun_1` in `status`; `cancel` moves a live run to cancelled, as the SDK does. */
  function world(
    status: string | null,
    opts: { cancelFails?: boolean; cancelledStatus?: string; events?: RunEvent[]; completedAt?: Date | undefined } = {},
  ) {
    const state = { status, cancels: [] as Array<[string, string]> };
    const runs = {
      completedAt: async () => opts.completedAt,
      status: async () => state.status,
      events: async () => (state.status === null ? null : (opts.events ?? evs())),
      cancel: async (id: string, reason: string) => {
        state.cancels.push([id, reason]);
        if (opts.cancelFails) throw new Error("the world is down");
        state.status = opts.cancelledStatus ?? "cancelled";
      },
    };
    return { state, runs };
  }
  async function seeded(ownerId: string | null = null) {
    const store = memoryCheckStore();
    // Started a minute before NOW, so a run the world can't see is not yet settled as gone.
    await store.add({ id: "wrun_1", documentName: "a.pdf", pasted: false, mode: "quick", startedAt: "2026-12-06T11:59:00.000Z", ownerId });
    return store;
  }

  it("cancels the run once with the reason, settles the check as stopped and says stopped", async () => {
    const { state, runs } = world("running");
    const store = await seeded();
    expect(await stopCheck("wrun_1", { store, runs, now: NOW })).toBe("stopped");
    expect(state.cancels).toEqual([["wrun_1", "Stopped in Spector"]]);
    expect(STOP_REASON).toBe("Stopped in Spector");
    const record = await store.get("wrun_1");
    expect(record).toMatchObject({ state: "stopped", finishedAt: "2026-12-06T10:00:01.000Z" });
    expect(record?.counts?.["Not finished"]).toBe(1);
    // A second stop finds it finished and cancels nothing more.
    expect(await stopCheck("wrun_1", { store, runs, now: NOW })).toBe("finished");
    expect(state.cancels).toHaveLength(1);
  });

  it("a stopped check is never recorded as failed", async () => {
    const { runs } = world("running");
    const store = await seeded();
    await stopCheck("wrun_1", { store, runs, now: NOW });
    expect((await store.get("wrun_1"))?.state).not.toBe("not_finished");
  });

  it("a check that already finished answers finished and cancels nothing", async () => {
    const { state, runs } = world("completed");
    const store = await seeded();
    expect(await stopCheck("wrun_1", { store, runs, now: NOW })).toBe("finished");
    expect(state.cancels).toEqual([]);
    expect((await store.get("wrun_1"))?.state).toBe("not_finished");
    await store.settle("wrun_1", { state: "finished", finishedAt: NOW.toISOString(), counts: zero, summary: "" });
    expect(await stopCheck("wrun_1", { store, runs, now: NOW })).toBe("finished");
  });

  it("an unknown id, and one the viewer can't see, answer not_found and cancel nothing", async () => {
    const { state, runs } = world("running");
    const store = await seeded("u-dana");
    expect(await stopCheck("wrun_nope", { store, runs, now: NOW })).toBe("not_found");
    expect(await stopCheck("wrun_1", { store, runs, now: NOW, viewer: { memberId: "u-priya", seesOwnerless: false } })).toBe("not_found");
    expect(await stopCheck("wrun_1", { store, runs, now: NOW, viewer: { memberId: "visitor:x", seesOwnerless: false } })).toBe("not_found");
    expect(state.cancels).toEqual([]);
    expect((await store.get("wrun_1"))?.state).toBe("running");
    expect(await stopCheck("wrun_1", { store, runs, now: NOW, viewer: { memberId: "u-dana", seesOwnerless: false } })).toBe("stopped");
  });

  it("a run the world can't find is not_found, and nothing is cancelled", async () => {
    const { state, runs } = world(null);
    const store = await seeded();
    expect(await stopCheck("wrun_1", { store, runs, now: NOW })).toBe("not_found");
    expect(state.cancels).toEqual([]);
  });

  it("a cancel that fails throws and leaves the check running", async () => {
    const { runs } = world("running", { cancelFails: true });
    const store = await seeded();
    await expect(stopCheck("wrun_1", { store, runs, now: NOW })).rejects.toThrow();
    expect((await store.get("wrun_1"))?.state).toBe("running");
  });

  it("a cancel that fails because the run just finished answers finished", async () => {
    const { state, runs } = world("running", { cancelFails: true });
    const store = await seeded();
    const cancel = runs.cancel;
    runs.cancel = async (id, reason) => {
      state.status = "completed";
      return cancel(id, reason);
    };
    expect(await stopCheck("wrun_1", { store, runs, now: NOW })).toBe("finished");
  });

  it("a store that can't settle after the cancel still answers stopped; reading the check settles it later", async () => {
    const { runs } = world("running");
    const real = await seeded();
    const store = { ...real, settle: async () => { throw new Error("disk"); } };
    expect(await stopCheck("wrun_1", { store, runs, now: NOW })).toBe("stopped");
    expect((await real.get("wrun_1"))?.state).toBe("running");
  });

  it("settles from an empty event list when the run's events can't be read", async () => {
    const { runs } = world("running");
    const store = await seeded();
    runs.events = async () => {
      throw new Error("stream down");
    };
    expect(await stopCheck("wrun_1", { store, runs, now: NOW })).toBe("stopped");
    expect((await store.get("wrun_1"))?.state).toBe("stopped");
  });

  const at = (e: RunEvent, seq: number) => ({ ...e, seq });
  const terminal = (type: "run_completed" | "run_failed"): RunEvent =>
    RunEvent.parse(
      type === "run_completed"
        ? { runId: "wrun_1", seq: 2, at: "2026-12-06T10:00:09.000Z", type, durationMs: 9 }
        : { runId: "wrun_1", seq: 2, at: "2026-12-06T10:00:09.000Z", type, error: "Something went wrong. Please try again." },
    );

  it("a run whose events already hold run_completed is settled finished, not stopped, and is not cancelled", async () => {
    const { state, runs } = world("running", { events: [...evs(), terminal("run_completed")] });
    const store = await seeded();
    expect(await stopCheck("wrun_1", { store, runs, now: NOW })).toBe("finished");
    expect(state.cancels).toEqual([]);
    expect(await store.get("wrun_1")).toMatchObject({ state: "finished", finishedAt: "2026-12-06T10:00:09.000Z" });
  });

  it("a run whose events already hold run_failed is settled not finished, and is not cancelled", async () => {
    const { state, runs } = world("running", { events: [...evs(), terminal("run_failed")] });
    const store = await seeded();
    expect(await stopCheck("wrun_1", { store, runs, now: NOW })).toBe("finished");
    expect(state.cancels).toEqual([]);
    expect((await store.get("wrun_1"))?.state).toBe("not_finished");
  });

  it("the stopped row's finishedAt is the run's completedAt, the time run_stopped carries", async () => {
    const completedAt = new Date("2026-12-06T10:05:00.000Z");
    const { runs } = world("running", { completedAt });
    const store = await seeded();
    expect(await stopCheck("wrun_1", { store, runs, now: NOW })).toBe("stopped");
    expect(await store.get("wrun_1")).toMatchObject({ state: "stopped", finishedAt: "2026-12-06T10:05:00.000Z" });
  });

  it("with no completedAt the stopped row is dated by the last event, as before", async () => {
    const { runs } = world("running", { completedAt: undefined });
    const store = await seeded();
    await stopCheck("wrun_1", { store, runs, now: NOW });
    expect((await store.get("wrun_1"))?.finishedAt).toBe("2026-12-06T10:00:01.000Z");
    void at;
  });

  it("has the agreed copy", () => {
    expect(ALREADY_FINISHED_COPY).toBe("This check has already finished.");
  });
});
