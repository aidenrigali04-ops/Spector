import "server-only";
import { checkStoreFor, type CheckStore } from "./check-store";
import { routeCheckAccess, storeViewer, type CheckAccess } from "./check-viewer";

type Env = Record<string, string | undefined>;

/**
 * The store `access` reads and writes (F6): a member's checks in the firm database, behind `can_read_run`; a
 * visitor's (or everyone's, with the firm database off) in the local store, as before. Null where there is
 * none, or when the firm database can't be opened: the routes then answer as they do with no store.
 */
export async function storeForAccess(env: Env, access: CheckAccess): Promise<CheckStore | null> {
  try {
    return await checkStoreFor(env, access.kind === "member" ? access.member : null);
  } catch {
    return null;
  }
}

/**
 * Whether the person asking may see check `runId`: `ok` with the firm database off (no filter, as before);
 * otherwise `ok` only for a check their store shows them (a member: `can_read_run`; a visitor: their own).
 * Anything else, including a visitor with no cookie yet or a store that can't be read, is `not_found`: the
 * same answer as an unknown id, so nobody learns that a walled check exists. There is no signed-out answer:
 * a visitor may run and read their own checks (owner, 2026-12-06). `unavailable` when who is asking can't be
 * told (the firm database failed to open).
 */
export async function checkAccessTo(env: Env, runId: string): Promise<"ok" | "not_found" | "unavailable"> {
  const access = await routeCheckAccess(env);
  if (!access) return "unavailable";
  if (access.kind === "open") return "ok";
  const viewer = storeViewer(access);
  if (!viewer) return "not_found";
  const store = await storeForAccess(env, access);
  try {
    return store && (await store.get(runId, viewer)) ? "ok" : "not_found";
  } catch {
    return "not_found";
  }
}
