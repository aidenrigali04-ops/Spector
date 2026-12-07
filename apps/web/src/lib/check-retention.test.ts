import { describe, expect, it, vi } from "vitest";
import type { StatusCounts } from "@spector/core";
import type { CheckViewer, NewCheck, Settlement } from "./check-store";
import { memoryCheckStore } from "./check-store/memory";

vi.mock("workflow/api", () => ({ getRun: vi.fn() }));

const { deleteCheck, purgeExpired, retentionDays, DEFAULT_RETENTION_DAYS } = await import("./check-retention");

const zero: StatusCounts = { Verified: 0, "Needs review": 0, "Not found": 0, Mismatch: 0, Unchecked: 0, "Not finished": 0 };
const NOW = new Date("2026-12-06T12:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const newCheck = (id: string, startedAt: string, ownerId: string | null = null): NewCheck => ({
  id,
  documentName: `${id}.pdf`,
  pasted: false,
  mode: "quick",
  startedAt,
  ownerId,
});
const ended = (finishedAt: string, state: Settlement["state"] = "finished"): Settlement => ({ state, finishedAt, counts: zero, summary: "" });

/** A world with a log of what was asked, and a status per run (default: finished). */
function world(statuses: Record<string, string | null> = {}) {
  const calls: string[] = [];
  const runs = {
    status: async (id: string) => (id in statuses ? statuses[id]! : "completed"),
    events: async () => [],
    removeData: vi.fn(async (id: string): Promise<"removed" | "running" | "missing"> => {
      calls.push(`data:${id}`);
      return "removed";
    }),
  };
  return { runs, calls };
}

async function seeded() {
  const store = memoryCheckStore();
  const del = store.delete.bind(store);
  const calls: string[] = [];
  store.delete = async (id) => {
    calls.push(`row:${id}`);
    return del(id);
  };
  await store.add(newCheck("wrun_a", daysAgo(1), "u-dana"));
  await store.settle("wrun_a", ended(daysAgo(1)));
  return { store, calls };
}

describe("deleteCheck", () => {
  it("removes the run's saved data first, then the index row", async () => {
    const { store, calls } = await seeded();
    const { runs } = world();
    runs.removeData.mockImplementation(async (id) => {
      calls.push(`data:${id}`);
      return "removed";
    });
    expect(await deleteCheck("wrun_a", { store, runs })).toBe("deleted");
    expect(calls).toEqual(["data:wrun_a", "row:wrun_a"]);
    expect(await store.get("wrun_a")).toBeNull();
  });

  it("keeps the row and reports an error when the run's data can't be removed", async () => {
    const { store, calls } = await seeded();
    const { runs } = world();
    runs.removeData.mockRejectedValue(new Error("disk said no"));
    await expect(deleteCheck("wrun_a", { store, runs })).rejects.toThrow();
    expect(calls).toEqual([]);
    expect(await store.get("wrun_a")).not.toBeNull();
  });

  it("refuses a running check and removes nothing", async () => {
    const store = memoryCheckStore();
    await store.add(newCheck("wrun_r", daysAgo(0)));
    const { runs } = world({ wrun_r: "running" });
    expect(await deleteCheck("wrun_r", { store, runs })).toBe("running");
    expect(runs.removeData).not.toHaveBeenCalled();
    expect(await store.get("wrun_r")).not.toBeNull();
  });

  it("refuses when the world says the run hasn't finished, even if the row looks settled", async () => {
    const { store } = await seeded();
    const { runs } = world();
    runs.removeData.mockResolvedValue("running");
    expect(await deleteCheck("wrun_a", { store, runs })).toBe("running");
    expect(await store.get("wrun_a")).not.toBeNull();
  });

  it("settles a row whose run has ended, then deletes it", async () => {
    const store = memoryCheckStore();
    await store.add(newCheck("wrun_s", daysAgo(0)));
    const { runs } = world({ wrun_s: "completed" });
    expect(await deleteCheck("wrun_s", { store, runs })).toBe("deleted");
    expect(runs.removeData).toHaveBeenCalledWith("wrun_s");
    expect(await store.get("wrun_s")).toBeNull();
  });

  it("deletes the row when the world no longer has the run (nothing of the text is left)", async () => {
    const { store } = await seeded();
    const { runs } = world();
    runs.removeData.mockResolvedValue("missing");
    expect(await deleteCheck("wrun_a", { store, runs })).toBe("deleted");
    expect(await store.get("wrun_a")).toBeNull();
  });

  it("answers not_found for an unknown id, and for a check this viewer can't see, touching nothing", async () => {
    const { store } = await seeded();
    const { runs } = world();
    const priya: CheckViewer = { memberId: "u-priya", seesOwnerless: false };
    const visitor: CheckViewer = { memberId: "visitor:v1", seesOwnerless: false };
    expect(await deleteCheck("wrun_nope", { store, runs, viewer: priya })).toBe("not_found");
    expect(await deleteCheck("wrun_a", { store, runs, viewer: priya })).toBe("not_found");
    expect(await deleteCheck("wrun_a", { store, runs, viewer: visitor })).toBe("not_found");
    expect(runs.removeData).not.toHaveBeenCalled();
    expect(await store.get("wrun_a")).not.toBeNull();
    // The owner can.
    expect(await deleteCheck("wrun_a", { store, runs, viewer: { memberId: "u-dana", seesOwnerless: true } })).toBe("deleted");
  });
});

describe("retentionDays", () => {
  it("defaults to 30, reads SPECTOR_RETENTION_DAYS, and never goes below 1", () => {
    expect(DEFAULT_RETENTION_DAYS).toBe(30);
    expect(retentionDays({})).toBe(30);
    expect(retentionDays({ SPECTOR_RETENTION_DAYS: "7" })).toBe(7);
    expect(retentionDays({ SPECTOR_RETENTION_DAYS: "0" })).toBe(1);
    expect(retentionDays({ SPECTOR_RETENTION_DAYS: "-5" })).toBe(1);
    expect(retentionDays({ SPECTOR_RETENTION_DAYS: "abc" })).toBe(30);
    expect(retentionDays({ SPECTOR_RETENTION_DAYS: "" })).toBe(30);
  });
});

describe("purgeExpired", () => {
  async function aged() {
    const store = memoryCheckStore();
    await store.add(newCheck("wrun_31", daysAgo(31), "u-dana"));
    await store.settle("wrun_31", ended(daysAgo(31)));
    await store.add(newCheck("wrun_29", daysAgo(29), "visitor:v1"));
    await store.settle("wrun_29", ended(daysAgo(29)));
    await store.add(newCheck("wrun_run", daysAgo(40)));
    return store;
  }

  it("deletes a 31-day-old finished check, keeps a 29-day-old one and any running one, whoever owns them", async () => {
    const store = await aged();
    const { runs } = world();
    expect(await purgeExpired({ store, runs, retentionDays: 30 }, NOW)).toBe(1);
    expect(await store.get("wrun_31")).toBeNull();
    expect(await store.get("wrun_29")).not.toBeNull();
    expect(await store.get("wrun_run")).not.toBeNull();
    expect(runs.removeData).toHaveBeenCalledTimes(1);
    expect(runs.removeData).toHaveBeenCalledWith("wrun_31");
  });

  it("runs at most once an hour", async () => {
    const store = await aged();
    const { runs } = world();
    const deps = { store, runs, retentionDays: 30 };
    const spy = vi.spyOn(store, "listFinishedBefore");
    await purgeExpired(deps, NOW);
    await purgeExpired(deps, new Date(NOW.getTime() + 59 * 60_000));
    expect(spy).toHaveBeenCalledTimes(1);
    await purgeExpired(deps, new Date(NOW.getTime() + 61 * 60_000));
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("never throws, keeps a check whose data won't go, and carries on with the rest", async () => {
    const store = await aged();
    await store.add(newCheck("wrun_32", daysAgo(32)));
    await store.settle("wrun_32", ended(daysAgo(32)));
    const { runs } = world();
    runs.removeData.mockImplementation(async (id) => {
      if (id === "wrun_31") throw new Error("nope");
      return "removed";
    });
    await expect(purgeExpired({ store, runs, retentionDays: 30 }, NOW)).resolves.toBe(1);
    expect(await store.get("wrun_31")).not.toBeNull();
    expect(await store.get("wrun_32")).toBeNull();

    const broken = memoryCheckStore();
    broken.listFinishedBefore = async () => {
      throw new Error("db gone");
    };
    await expect(purgeExpired({ store: broken, runs, retentionDays: 30 }, NOW)).resolves.toBe(0);
  });
});
