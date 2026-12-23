import { connection } from "next/server";
import { getWorkflowRun } from "@spector/db";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { REVIEW_NOT_FOUND_COPY, REVIEW_RETRY_COPY, REVIEW_SIGN_IN_COPY, reviewError, reviewJson, workflowReviewOn } from "@/server/workflows/review";

/**
 * A run and its proposals, as the review panel shows them (F track, slice 2): 200 `{ run }`.
 * 404 while review is off; 401 signed out; 404 a run that is missing, elsewhere or closed to this member, alike;
 * 503 to try again.
 */
export async function GET(_request: Request, { params }: RouteContext<"/api/workflows/runs/[id]">) {
  await connection();
  if (!workflowReviewOn(process.env)) return reviewError(404, REVIEW_NOT_FOUND_COPY);
  const member = await currentMember();
  if (!member) return reviewError(401, REVIEW_SIGN_IN_COPY);
  const db = await firmDbFromEnv(process.env);
  if (!db) return reviewError(404, REVIEW_NOT_FOUND_COPY);
  const { id } = await params;
  try {
    const run = await getWorkflowRun(db, member, id);
    return run ? reviewJson({ run }) : reviewError(404, REVIEW_NOT_FOUND_COPY);
  } catch {
    return reviewError(503, REVIEW_RETRY_COPY);
  }
}
