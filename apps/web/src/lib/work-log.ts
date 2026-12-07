import "server-only";
import { loggedModel, withCallContext, type CallContext, type StructuredModel } from "@spector/brain";
import { workLogActorForRun, workLogSink, type SpectorDb } from "@spector/db";
import { localDbOn } from "./local-db";

type Env = Record<string, string | undefined>;

/**
 * `model`, writing one AI work log row per call to the firm database, as `ids.memberId`, tagged with `ids`.
 * Writing is never awaited and never changes a call (see `loggedModel`).
 */
export function workLogged(model: StructuredModel, db: SpectorDb, ids: Omit<CallContext, "purpose">): StructuredModel {
  return withCallContext(loggedModel(model, workLogSink(db)), ids);
}

/** The key `localDbFromEnv` keeps its one database under (local-db.ts). */
const LOCAL_DB = Symbol.for("spector.localDb");

/** The process's local firm database if it has already been opened (never opens one), or null. */
export async function openedLocalDb(): Promise<SpectorDb | null> {
  const p = (globalThis as { [LOCAL_DB]?: Promise<SpectorDb> })[LOCAL_DB];
  return p ? p.catch(() => null) : null;
}

let warned = false;

/**
 * A workflow check's model, logged as the member who ran it when the firm database is on and the run has a
 * firm row; otherwise `model` itself, unchanged (database off, a visitor's check, a chat's check, which its
 * turn logs). The database is the one the start route already opened: a step never opens one. A failed look-up
 * is logged once, with the run id only, and the check goes on unlogged.
 */
export async function runWorkLog(
  model: StructuredModel,
  runId: string,
  env: Env,
  findDb: () => Promise<SpectorDb | null> = openedLocalDb,
): Promise<StructuredModel> {
  if (!localDbOn(env)) return model;
  try {
    const db = await findDb();
    if (!db) return model;
    const actor = await workLogActorForRun(db, runId);
    if (!actor) return model;
    return workLogged(model, db, { firmId: actor.firmId, memberId: actor.userId, runId });
  } catch {
    if (!warned) {
      warned = true;
      console.error("The AI work log is off for this check: its author couldn't be read.", { runId });
    }
    return model;
  }
}
