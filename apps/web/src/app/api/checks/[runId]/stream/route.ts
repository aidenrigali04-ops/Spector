import { connection } from "next/server";
import { getRun } from "workflow/api";
import { checksEnabled, chunksOf, NOT_FOUND_COPY, resumeFrom, sseFrames } from "@/lib/checks-server";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

const RUN_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * A run's events as Server-Sent Events: each message's `id` is the event's seq and its `data` the
 * RunEvent as JSON. Resume with `?from=<seq>` or the `Last-Event-ID` header (EventSource sends it on
 * reconnect). Ends after `run_completed` or `run_failed`. 404 while SPECTOR_CHECKS_ENABLED is off.
 *
 * The run's durable stream holds one chunk per workflow step; it is read from the start and events before
 * the resume point are skipped, so a reconnect never repeats one, even when a retried step wrote its
 * batch twice.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/checks/[runId]/stream">) {
  await connection();
  if (!checksEnabled(process.env)) return error(404, NOT_FOUND_COPY);

  const { runId } = await ctx.params;
  if (!RUN_ID.test(runId)) return error(404, "This check wasn't found.");
  const from = resumeFrom(new URL(request.url), request.headers);
  if (from === null) return error(400, "`from` must be a whole number.");

  const run = getRun(runId);
  try {
    if (!(await run.exists)) return error(404, "This check wasn't found.");
  } catch {
    return error(404, "This check wasn't found.");
  }

  const source = run.getReadable({ startIndex: 0 });
  const encoder = new TextEncoder();
  const frames = sseFrames(chunksOf(source), from);
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await frames.next();
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(next.value));
      } catch {
        controller.close();
      }
    },
    async cancel() {
      await frames.return(undefined);
    },
  });
  request.signal.addEventListener("abort", () => {
    void frames.return(undefined);
  });

  return new Response(body, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
