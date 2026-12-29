import { connection } from "next/server";
import { EditProposalBody, parseProposalPayload } from "@spector/core";
import { editWorkflowProposal, workflowProposalKind } from "@spector/db";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import {
  REVIEW_BAD_REQUEST_COPY,
  REVIEW_NOT_FOUND_COPY,
  REVIEW_RETRY_COPY,
  REVIEW_SIGN_IN_COPY,
  REVIEW_STALE_COPY,
  REVIEW_VIEW_ONLY_COPY,
  reviewError,
  reviewJson,
  workflowReviewOn,
} from "@/server/workflows/review";

/**
 * Edits a proposal (F track, slice 2): `{ revision, payload }` → 200 `{ revision }`, the new one. An edit never
 * changes a revision: it writes the next, and whatever was decided on the old one no longer counts.
 *
 * 404 while review is off; 401 signed out; 400 a body or payload that can't be saved (with the reason, for the
 * form); 404 a proposal that is missing, elsewhere or closed to this member, alike; 409 when someone changed it
 * first or it is already saved; 503 to try again.
 */
export async function PATCH(request: Request, { params }: RouteContext<"/api/workflows/proposals/[id]">) {
  await connection();
  if (!workflowReviewOn(process.env)) return reviewError(404, REVIEW_NOT_FOUND_COPY);
  const member = await currentMember();
  if (!member) return reviewError(401, REVIEW_SIGN_IN_COPY);
  const body = EditProposalBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return reviewError(400, REVIEW_BAD_REQUEST_COPY);
  const db = await firmDbFromEnv(process.env);
  if (!db) return reviewError(404, REVIEW_NOT_FOUND_COPY);
  const { id } = await params;
  try {
    const kind = await workflowProposalKind(db, member, id);
    if (!kind) return reviewError(404, REVIEW_NOT_FOUND_COPY);
    const payload = parseProposalPayload(kind, body.data.payload);
    if (!payload.ok) return reviewError(400, payload.message);
    const edited = await editWorkflowProposal(db, member, id, body.data.revision, payload.payload);
    if (edited.status === "not_found") return reviewError(404, REVIEW_NOT_FOUND_COPY);
    if (edited.status === "stale") return reviewError(409, REVIEW_STALE_COPY);
    if (edited.status === "view_only") return reviewError(403, REVIEW_VIEW_ONLY_COPY);
    if (edited.status === "invalid") return reviewError(400, REVIEW_BAD_REQUEST_COPY);
    return reviewJson({ revision: edited.revision });
  } catch {
    return reviewError(503, REVIEW_RETRY_COPY);
  }
}
