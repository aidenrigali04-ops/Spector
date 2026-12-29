import { connection } from "next/server";
import { DecideBody } from "@spector/core";
import { decideWorkflowProposal } from "@spector/db";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import {
  REVIEW_BAD_REQUEST_COPY,
  REVIEW_NOT_FOUND_COPY,
  REVIEW_RETRY_COPY,
  REVIEW_ROLE_COPY,
  REVIEW_SIGN_IN_COPY,
  REVIEW_STALE_COPY,
  REVIEW_VIEW_ONLY_COPY,
  reviewError,
  reviewJson,
  workflowReviewOn,
} from "@/server/workflows/review";

/**
 * Decides one revision of a proposal (F track, slice 2): `{ revision, requestId, decision: "approve" | "skip" }`,
 * and nothing else. The change is rebuilt from the stored revision and saved exactly once: the same request again,
 * or a second approval of a saved revision, answers with the first receipt.
 *
 * 200 `{ outcome: "applied", replay, receipt }`, `{ outcome: "skipped", replay }`, `{ outcome: "failed", failure }`
 * or `{ outcome: "source_changed", sources }`. 404 while review is off; 401 signed out; 400 a body that can't be
 * read; 404 a proposal that is missing, elsewhere or closed to this member, alike; 403 when it asks for an
 * attorney; 409 when the revision is not the current one or the request id was used for something else; 503 to
 * try again with the same request id.
 */
export async function POST(request: Request, { params }: RouteContext<"/api/workflows/proposals/[id]/decisions">) {
  await connection();
  if (!workflowReviewOn(process.env)) return reviewError(404, REVIEW_NOT_FOUND_COPY);
  const member = await currentMember();
  if (!member) return reviewError(401, REVIEW_SIGN_IN_COPY);
  const body = DecideBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return reviewError(400, REVIEW_BAD_REQUEST_COPY);
  const db = await firmDbFromEnv(process.env);
  if (!db) return reviewError(404, REVIEW_NOT_FOUND_COPY);
  const { id } = await params;
  try {
    const decided = await decideWorkflowProposal(db, member, id, body.data);
    if (decided.status === "not_found") return reviewError(404, REVIEW_NOT_FOUND_COPY);
    if (decided.status === "stale") return reviewError(409, REVIEW_STALE_COPY);
    if (decided.status === "forbidden") return reviewError(403, REVIEW_ROLE_COPY);
    if (decided.status === "view_only") return reviewError(403, REVIEW_VIEW_ONLY_COPY);
    if (decided.status === "invalid") return reviewError(400, REVIEW_BAD_REQUEST_COPY);
    return reviewJson(decided.result);
  } catch {
    return reviewError(503, REVIEW_RETRY_COPY);
  }
}
