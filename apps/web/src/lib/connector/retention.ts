import "server-only";
import type { PostgresConnectorLinks } from "@spector/db";

/**
 * Retention for checks started through a connector link: a run's saved data holds the draft's text, so it goes
 * after the same window as a check on the site. The `connector_runs` row goes with it, and only with it: a run
 * whose data would not go keeps its row, so the next pass tries again.
 */
export interface ConnectorPurgeDeps {
  store: Pick<PostgresConnectorLinks, "runsStartedBefore" | "removeRun">;
  runs: { removeData(id: string): Promise<"removed" | "running" | "missing"> };
  retentionDays: number;
}

const DAY_MS = 86_400_000;
/** Runs removed in one pass; the rest go in the next. */
const BATCH = 200;

/** Never throws. Answers how many checks were removed. */
export async function purgeConnectorRuns(deps: ConnectorPurgeDeps, now: Date = new Date()): Promise<number> {
  let removed = 0;
  try {
    const cutoff = new Date(now.getTime() - deps.retentionDays * DAY_MS);
    for (const { runId } of await deps.store.runsStartedBefore(cutoff, BATCH)) {
      try {
        // A run still going past the window is left alone; one the world no longer has holds no text.
        if ((await deps.runs.removeData(runId)) === "running") continue;
        await deps.store.removeRun(runId);
        removed += 1;
      } catch {
        // This one stays until the next pass.
      }
    }
  } catch {
    // The store couldn't be read; the next pass tries again.
  }
  return removed;
}
