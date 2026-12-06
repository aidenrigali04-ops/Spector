import "server-only";
import type { CheckViewer } from "./check-store";
import { currentMember, foundationOn, type Member } from "./member";

type Env = Record<string, string | undefined>;

export const SIGN_IN_TO_RUN_COPY = "Sign in to run a check.";
export const SIGN_IN_TO_SEE_COPY = "Sign in to see your checks.";

/** What a member may see of the check store (RF1): their own checks; the owner account also the ownerless ones. */
export function viewerOf(member: Pick<Member, "userId" | "role">): CheckViewer {
  return { memberId: member.userId, seesOwnerless: member.role === "owner" };
}

export type CheckAccess = { signedIn: false } | { signedIn: true; viewer: CheckViewer | undefined };

/**
 * Who is asking, for the check routes. With the firm database off: no viewer (everything, as before).
 * With it on: the signed-in member's viewer, or `signedIn: false` (the route answers 401).
 */
export async function checkAccess(env: Env = process.env): Promise<CheckAccess> {
  if (!foundationOn(env)) return { signedIn: true, viewer: undefined };
  const member = await currentMember();
  return member ? { signedIn: true, viewer: viewerOf(member) } : { signedIn: false };
}
