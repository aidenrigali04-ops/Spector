import { connection } from "next/server";
import { listRecoveryJobs } from "@spector/db";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { EVENTS_NOT_FOUND_COPY, EVENTS_RETRY_COPY, EVENTS_SIGN_IN_COPY, canRecover, eventsError, eventsJson, workflowEventsOn } from "@/server/workflows/events";

/**
 * The recovery list (F track, slice 3): background jobs that ran out of tries, time or budget, for the firm's
 * owners and admins, behind each matter's wall.
 *
 * 200 `{ jobs }`. 404 while it is off, and for a member who is not an owner or admin; 401 signed out; 503 to try
 * again.
 */
export async function GET() {
  await connection();
  if (!workflowEventsOn(process.env)) return eventsError(404, EVENTS_NOT_FOUND_COPY);
  const member = await currentMember();
  if (!member) return eventsError(401, EVENTS_SIGN_IN_COPY);
  if (!canRecover(member.role)) return eventsError(404, EVENTS_NOT_FOUND_COPY);
  const db = await firmDbFromEnv(process.env);
  if (!db) return eventsError(404, EVENTS_NOT_FOUND_COPY);
  try {
    return eventsJson({ jobs: await listRecoveryJobs(db, member) });
  } catch {
    return eventsError(503, EVENTS_RETRY_COPY);
  }
}
