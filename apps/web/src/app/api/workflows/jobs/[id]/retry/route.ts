import { connection } from "next/server";
import { retryWorkflowJob } from "@spector/db";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { EVENTS_NOT_FOUND_COPY, EVENTS_RETRY_COPY, EVENTS_SIGN_IN_COPY, canRecover, eventsError, eventsJson, workflowEventsOn } from "@/server/workflows/events";

/**
 * Retry, from the recovery list (F track, slice 3): sends a stopped job back to the queue, where it carries on
 * from its checkpoint. It takes no body.
 *
 * 200 `{ ok: true }`. 404 while it is off; 401 signed out; 404 a job that is missing, not stopped, another
 * firm's, behind a wall, or asked for by someone who is not an owner or admin, alike; 503 to try again.
 */
export async function POST(_request: Request, { params }: RouteContext<"/api/workflows/jobs/[id]/retry">) {
  await connection();
  if (!workflowEventsOn(process.env)) return eventsError(404, EVENTS_NOT_FOUND_COPY);
  const member = await currentMember();
  if (!member) return eventsError(401, EVENTS_SIGN_IN_COPY);
  if (!canRecover(member.role)) return eventsError(404, EVENTS_NOT_FOUND_COPY);
  const db = await firmDbFromEnv(process.env);
  if (!db) return eventsError(404, EVENTS_NOT_FOUND_COPY);
  const { id } = await params;
  try {
    const done = await retryWorkflowJob(db, member, id);
    return done.status === "ok" ? eventsJson({ ok: true }) : eventsError(404, EVENTS_NOT_FOUND_COPY);
  } catch {
    return eventsError(503, EVENTS_RETRY_COPY);
  }
}
