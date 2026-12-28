import { describe, expect, it, vi } from "vitest";
import { connectorPurgeWanted, purgeConnectorRuns, type ConnectorPurgeDeps } from "./retention";

vi.mock("server-only", () => ({}));

const NOW = new Date("2026-12-27T12:00:00Z");
const DAY = 86_400_000;

function fake(outcomes: Record<string, "removed" | "running" | "missing" | "throws">) {
  const rows = new Map<string, Date>([
    ["old_done", new Date(NOW.getTime() - 40 * DAY)],
    ["old_running", new Date(NOW.getTime() - 35 * DAY)],
    ["old_stuck", new Date(NOW.getTime() - 33 * DAY)],
    ["old_gone", new Date(NOW.getTime() - 31 * DAY)],
    ["new_done", new Date(NOW.getTime() - 2 * DAY)],
  ]);
  const deps: ConnectorPurgeDeps = {
    store: {
      runsStartedBefore: async (cutoff, limit) =>
        [...rows]
          .filter(([, at]) => at < cutoff)
          .slice(0, limit)
          .map(([runId]) => ({ linkId: "l1", runId })),
      removeRun: async (runId) => void rows.delete(runId),
    },
    runs: {
      removeData: vi.fn(async (id: string) => {
        const o = outcomes[id] ?? "removed";
        if (o === "throws") throw new Error("world down");
        return o;
      }),
    },
    retentionDays: 30,
  };
  return { deps, rows };
}

describe("purgeConnectorRuns", () => {
  it("removes the saved data and the row of every connector check past the window, and keeps the rest", async () => {
    const { deps, rows } = fake({ old_running: "running", old_stuck: "throws", old_gone: "missing" });
    expect(await purgeConnectorRuns(deps, NOW)).toBe(2);
    // Kept: one inside the window, one still running, one whose data would not go (the row stays, to try again).
    expect([...rows.keys()].sort()).toEqual(["new_done", "old_running", "old_stuck"]);
    expect(deps.runs.removeData).not.toHaveBeenCalledWith("new_done");
  });

  it("never throws when the store can't be read", async () => {
    const { deps } = fake({});
    const broken = { ...deps, store: { ...deps.store, runsStartedBefore: async () => Promise.reject(new Error("down")) } };
    expect(await purgeConnectorRuns(broken, NOW)).toBe(0);
  });
});

describe("connectorPurgeWanted", () => {
  it("does not depend on the connector being on: drafts already sent still go on time", () => {
    expect(connectorPurgeWanted({ SPECTOR_DATABASE_URL: "postgresql://db.invalid:6543/postgres" })).toBe(true);
    expect(connectorPurgeWanted({ SPECTOR_DATABASE_URL: "postgresql://db.invalid:6543/postgres", SPECTOR_CONNECTOR: "false" })).toBe(true);
    expect(connectorPurgeWanted({ NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production" })).toBe(false);
  });
});
