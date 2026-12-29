import "server-only";
import { flagOn } from "@/lib/env";

type Env = Record<string, string | undefined>;

/**
 * Review once, commit once (F track, slice 2) is off unless `SPECTOR_WORKFLOW_REVIEW=true`. Off, its routes and
 * its page answer 404 before anything else is looked at.
 */
export function workflowReviewOn(env: Env): boolean {
  return flagOn(env.SPECTOR_WORKFLOW_REVIEW);
}

export const REVIEW_NOT_FOUND_COPY = "Not found.";
export const REVIEW_SIGN_IN_COPY = "Sign in to review this.";
export const REVIEW_BAD_REQUEST_COPY = "The request couldn't be read.";
export const REVIEW_STALE_COPY = "This changed since you opened it. Read it again before deciding.";
export const REVIEW_ROLE_COPY = "An attorney approves this one.";
export const REVIEW_VIEW_ONLY_COPY = "You can view this matter, not change it.";
export const REVIEW_RETRY_COPY = "This couldn't be saved just now. Try again.";

const NO_STORE = { "cache-control": "no-store" };
export const reviewError = (status: number, message: string) => Response.json({ error: message }, { status, headers: NO_STORE });
export const reviewJson = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });
