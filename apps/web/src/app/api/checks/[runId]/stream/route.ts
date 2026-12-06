import { connection } from "next/server";
import { getRun } from "workflow/api";
import { checkStoreFromEnv } from "@/lib/check-store";
import { checkAccess, SIGN_IN_TO_SEE_COPY } from "@/lib/check-viewer";
import { checksEnabled, NOT_FOUND_COPY, resumeFrom, streamResponse } from "@/lib/checks-server";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

const RUN_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * A run's events as Server-Sent Events: each message's `id` is the event's seq and its `data` the
 * RunEvent as JSON. Resume with `?from=<seq>` or the `Last-Event-ID` header (EventSource sends it on
 * reconnect). Ends after `run_completed`, `run_failed` or `run_stopped`, or once a finished run's last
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
  const access = await checkAccess(process.env);
  if (!access.signedIn) return error(401, SIGN_IN_TO_SEE_COPY);

  const { runId } = await ctx.params;
  if (!RUN_ID.test(runId)) return error(404, "This check wasn't found.");
  // With the firm database on, only the member's own checks stream: another member's id reads as missing.
  if (access.viewer) {
    try {
      if (!(await checkStoreFromEnv(process.env)?.get(runId, access.viewer))) return error(404, "This check wasn't found.");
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
      open: () => run.getReadable({ startIndex: 0 }),
      signal: request.signal,
    });
  } catch {
    return error(503, "The check's progress couldn't be read. Please try again.");
  }
}
