import { connection } from "next/server";
import { getRun } from "workflow/api";
import { checkStoreFromEnv } from "@/lib/check-store";
import { checkAccess, storeViewer } from "@/lib/check-viewer";
import { checksEnabled, NOT_FOUND_COPY, resumeFrom, streamResponse } from "@/lib/checks-server";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

const RUN_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * A run's events as Server-Sent Events: each message's `id` is the event's seq and its `data` the
 * RunEvent as JSON. Resume with `?from=<seq>` or the `Last-Event-ID` header (EventSource sends it on
 * reconnect). Ends after `run_completed`, `run_failed` or `run_stopped` (a cancelled run's stream ends with one
 * `run_stopped` that the server adds, see `streamResponse`), or once a finished run's last
 * chunk has been read (a run that ended without its terminal event); a reconnect to a finished run with nothing left
 * to send gets 204, so EventSource stops retrying. While a run is quiet a named `ping` event (no id) goes
 * out every 15 s, so the client can tell a quiet run from a stalled connection. 404 while checks are off
 * (`checksEnabled`).
 *
 * The run's durable stream holds one chunk per workflow step; it is read from the start and events before
 * the resume point are skipped, so a reconnect never repeats one, even when a retried step wrote its
 * batch twice.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/checks/[runId]/stream">) {
  await connection();
  if (!checksEnabled(process.env)) return error(404, NOT_FOUND_COPY);
  const viewer = storeViewer(await checkAccess(process.env));

  const { runId } = await ctx.params;
  if (!RUN_ID.test(runId)) return error(404, "This check wasn't found.");
  // With the firm database on, only the reader's own checks stream (a member's or a visitor's): anyone
  // else's id reads as missing, and a visitor with no cookie yet has none.
  if (viewer === null) return error(404, "This check wasn't found.");
  if (viewer) {
    try {
      if (!(await checkStoreFromEnv(process.env)?.get(runId, viewer))) return error(404, "This check wasn't found.");
    } catch {
      return error(404, "This check wasn't found.");
    }
  }
  const from = resumeFrom(new URL(request.url), request.headers);
  if (from === null) return error(400, "`from` must be a whole number.");

  const run = getRun(runId);
  try {
    if (!(await run.exists)) return error(404, "This check wasn't found.");
  } catch {
    return error(404, "This check wasn't found.");
  }

  try {
    return await streamResponse({
      from,
      status: () => run.status,
      completedAt: () => run.completedAt,
      runId,
      open: () => run.getReadable({ startIndex: 0 }),
      signal: request.signal,
    });
  } catch {
    return error(503, "The check's progress couldn't be read. Please try again.");
  }
}
