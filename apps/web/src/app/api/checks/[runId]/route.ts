import { connection } from "next/server";
import { reconcile, workflowRuns } from "@/lib/check-history";
import { firmOwnsRun, type CheckStore } from "@/lib/check-store";
import { storeForAccess } from "@/lib/check-access";
import { publicRecord } from "@/lib/check-record";
import { CHECKS_UNAVAILABLE_COPY, routeCheckAccess, storeViewer } from "@/lib/check-viewer";
import { deleteCheck, workflowCheckRuns } from "@/lib/check-retention";
import { checksEnabled, NOT_FOUND_COPY } from "@/lib/checks-server";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

const RUN_ID = /^[A-Za-z0-9_-]{1,128}$/;
const UNKNOWN_COPY = "This check wasn't found.";

/**
 * One check from history: `{ check: CheckRecord }`, settled against its run first. 404 while checks are
 * off or there is no store; an unknown id is 404 "This check wasn't found." Its events come from
 * `/api/checks/<runId>/stream`.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/checks/[runId]">) {
  await connection();
  if (!checksEnabled(process.env)) return error(404, NOT_FOUND_COPY);
  const access = await routeCheckAccess(process.env);
  if (!access) return error(503, CHECKS_UNAVAILABLE_COPY);
  const viewer = storeViewer(access);
  const store: CheckStore | null = await storeForAccess(process.env, access);
  if (!store) return error(404, NOT_FOUND_COPY);

  const { runId } = await ctx.params;
  // A visitor with no visitor cookie yet has no checks: every id reads as missing.
  if (!RUN_ID.test(runId) || viewer === null) return error(404, UNKNOWN_COPY);
  try {
    // Another member's or visitor's check reads exactly like a missing one.
    const record = await store.get(runId, viewer);
    if (!record) return error(404, UNKNOWN_COPY);
    return Response.json({ check: publicRecord(await reconcile(store, record, workflowRuns), viewer) });
  } catch {
    return error(503, "This check couldn't be read. Please try again.");
  }
}

/**
 * Deletes one check: its run's saved data (which holds the brief's text), then its history row. 204 when
 * deleted; 404 when there is no such check, or it isn't the reader's (the same answer and body, and
 * nothing is removed); 409 while it is still running; 503 when its data couldn't be removed (the row stays).
 * Refused while checks are off or there is no store, like the other check routes.
 */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/checks/[runId]">) {
  await connection();
  if (!checksEnabled(process.env)) return error(404, NOT_FOUND_COPY);
  const access = await routeCheckAccess(process.env);
  if (!access) return error(503, CHECKS_UNAVAILABLE_COPY);
  const viewer = storeViewer(access);
  const store: CheckStore | null = await storeForAccess(process.env, access);
  if (!store) return error(404, NOT_FOUND_COPY);

  const { runId } = await ctx.params;
  if (!RUN_ID.test(runId) || viewer === null) return error(404, UNKNOWN_COPY);
  try {
    // The local store (a visitor's, or the firm database off) never removes data a firm row owns.
    const ownedElsewhere = access.kind === "member" ? undefined : await firmOwnsRun(process.env);
    const outcome = await deleteCheck(runId, { store, runs: workflowCheckRuns, viewer, ...(ownedElsewhere ? { ownedElsewhere } : {}) });
    if (outcome === "not_found") return error(404, UNKNOWN_COPY);
    if (outcome === "running") return error(409, "This check is still running. Delete it once it has finished.");
    return new Response(null, { status: 204 });
  } catch {
    return error(503, "This check couldn't be deleted. Please try again.");
  }
}
