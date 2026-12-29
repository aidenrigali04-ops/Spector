import { connection } from "next/server";
import { CreateRunBody } from "@spector/core";
import { createWorkflowRun } from "@spector/db";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { REVIEW_BAD_REQUEST_COPY, REVIEW_NOT_FOUND_COPY, REVIEW_RETRY_COPY, REVIEW_SIGN_IN_COPY, REVIEW_VIEW_ONLY_COPY, reviewError, reviewJson, workflowReviewOn } from "@/server/workflows/review";

/**
 * Starts a run: a person's proposed changes about one client or one matter (F track, slice 2).
 * `{ client | matter, title, items: [{ kind, payload, sources?, requiredRole? }] }` → 201 `{ id }`.
 *
 * 404 while review is off; 401 signed out; 400 a body that can't be read or a proposal that can't be saved;
 * 404 a client or matter that is missing, elsewhere or closed to this member, alike; 403 one they can only view; 503 to try again.
 */
export async function POST(request: Request) {
  await connection();
  if (!workflowReviewOn(process.env)) return reviewError(404, REVIEW_NOT_FOUND_COPY);
  const member = await currentMember();
  if (!member) return reviewError(401, REVIEW_SIGN_IN_COPY);
  const body = CreateRunBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return reviewError(400, REVIEW_BAD_REQUEST_COPY);
  const db = await firmDbFromEnv(process.env);
  if (!db) return reviewError(404, REVIEW_NOT_FOUND_COPY);
  try {
    const made = await createWorkflowRun(db, member, { clientId: body.data.client, matterId: body.data.matter, title: body.data.title, items: body.data.items });
    if (made.status === "not_found") return reviewError(404, REVIEW_NOT_FOUND_COPY);
    if (made.status === "invalid") return reviewError(400, REVIEW_BAD_REQUEST_COPY);
    if (made.status === "view_only") return reviewError(403, REVIEW_VIEW_ONLY_COPY);
    return reviewJson({ id: made.id }, 201);
  } catch {
    return reviewError(503, REVIEW_RETRY_COPY);
  }
}
