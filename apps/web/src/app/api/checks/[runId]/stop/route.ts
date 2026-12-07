import { connection } from "next/server";
import type { CheckStore } from "@/lib/check-store";
import { storeForAccess } from "@/lib/check-access";
import { stopCheck, workflowStopRuns } from "@/lib/check-stop";
import { CHECKS_UNAVAILABLE_COPY, routeCheckAccess, storeViewer } from "@/lib/check-viewer";
import { ALREADY_FINISHED_COPY, checksEnabled, NOT_FOUND_COPY, STOP_FAILED_COPY } from "@/lib/checks-server";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

const RUN_ID = /^[A-Za-z0-9_-]{1,128}$/;
const UNKNOWN_COPY = "This check wasn't found.";

/**
 * Stops a running check: cancels its run, then settles its history row as stopped. 200 `{ state: "stopped" }`;
 * 404 when there is no such check, or it isn't the reader's (the same answer and body as an unknown id, and
 * nothing is cancelled); 409 "This check has already finished." once it has ended; 503 when the run couldn't
 * be cancelled (it keeps running; try again). Refused while checks are off or there is no store, like the
 * other check routes. The stream of a stopped check ends with one `run_stopped` event.
 */
export async function POST(_request: Request, ctx: RouteContext<"/api/checks/[runId]/stop">) {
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
    const outcome = await stopCheck(runId, { store, runs: workflowStopRuns, ...(viewer ? { viewer } : {}) });
    if (outcome === "not_found") return error(404, UNKNOWN_COPY);
    if (outcome === "finished") return error(409, ALREADY_FINISHED_COPY);
    return Response.json({ state: "stopped" });
  } catch {
    return error(503, STOP_FAILED_COPY);
  }
}
