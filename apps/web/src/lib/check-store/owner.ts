/**
 * Who owns a check: a member's user id, `visitor:<uuid>` for a signed-out visitor (lib/visitor.ts), or
 * null (older local history, the firm owner's). A member's id is a bare UUID, so the two never collide.
 */
export const VISITOR_OWNER_PREFIX = "visitor:";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const visitorOwnerId = (vid: string): string => `${VISITOR_OWNER_PREFIX}${vid}`;

/** Whether `owner` is a visitor's owner id. */
export function isVisitorOwnerId(owner: string): boolean {
  return owner.startsWith(VISITOR_OWNER_PREFIX) && UUID.test(owner.slice(VISITOR_OWNER_PREFIX.length));
}

/** The guard every store's `reown` runs first: only a visitor's checks move, and only to a member. */
export function assertReownable(from: string, to: string): void {
  if (!isVisitorOwnerId(from)) throw new Error("Only a visitor's checks can move to an account.");
  if (!to || to.startsWith(VISITOR_OWNER_PREFIX)) throw new Error("A visitor's checks move only to a member.");
}
