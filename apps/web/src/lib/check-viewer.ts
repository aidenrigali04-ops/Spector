import "server-only";
import type { CheckViewer } from "./check-store";
import { currentMember, foundationOn, type Member } from "./member";
import { currentVisitor } from "./visitor";

type Env = Record<string, string | undefined>;

/** What a member may see of the check store (RF1): their own checks; the owner account also the ownerless ones. */
export function viewerOf(member: Pick<Member, "userId" | "role">): CheckViewer {
  return { memberId: member.userId, seesOwnerless: member.role === "owner" };
}

/** What a signed-out visitor may see: the checks their own visitor id ran, nothing else. */
export function visitorViewerOf(visitorOwnerId: string): CheckViewer {
  return { memberId: visitorOwnerId, seesOwnerless: false };
}

/**
 * Who is asking, for the check routes and pages.
 * - `open`: the firm database is off; no filter (everything, as before).
 * - `member`: the signed-in member and what they may see.
 * - `visitor`: signed out (owner, 2026-12-06: checks are free). `viewer` is null until their first check
 *   sets the visitor cookie: they then see nothing, so History is empty and every id is not found.
 */
export type CheckAccess =
  | { kind: "open" }
  | { kind: "member"; member: Member; viewer: CheckViewer }
  | { kind: "visitor"; viewer: CheckViewer | null };

export async function checkAccess(env: Env = process.env): Promise<CheckAccess> {
  if (!foundationOn(env)) return { kind: "open" };
  const member = await currentMember();
  if (member) return { kind: "member", member, viewer: viewerOf(member) };
  const visitor = await currentVisitor(env);
  return { kind: "visitor", viewer: visitor ? visitorViewerOf(visitor) : null };
}

/** What a check route answers (503) when who is asking can't be told: the firm database failed to open. */
export const CHECKS_UNAVAILABLE_COPY = "Checks couldn't be opened right now. Please try again.";

/** `checkAccess` for the routes: null when it throws, so the route answers 503 with fixed copy, never a bare 500. */
export async function routeCheckAccess(env: Env = process.env): Promise<CheckAccess | null> {
  try {
    return await checkAccess(env);
  } catch {
    return null;
  }
}

/**
 * The store filter for `access`: undefined for no filter (firm database off), null when the reader may see
 * nothing (a visitor with no cookie yet; answer empty or not found without reading the store).
 */
export function storeViewer(access: CheckAccess): CheckViewer | undefined | null {
  return access.kind === "open" ? undefined : access.viewer;
}
