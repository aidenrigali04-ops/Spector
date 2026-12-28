import "server-only";
import { memberOf, PostgresConnectorLinks, serverQueryable, type ConnectorLink } from "@spector/db";
import { firmDbFromEnv } from "@/lib/db";
import { newToken, tokenHash, type LinkState } from "./links";

type Env = Record<string, string | undefined>;

/**
 * A member's connector links: made in Settings by the signed-in member, with no last day, and turned off there.
 * A link acts as that member in that firm. The tables are server-only, so every read and write here names the
 * member it is for: nothing but these functions stands between one member's links and another's.
 */
export const MEMBER_LINK_MAX = 5;

export interface Member {
  userId: string;
  firmId: string;
}

export interface MemberLinkDeps {
  links: Pick<PostgresConnectorLinks, "issue" | "listOwned" | "revokeOwned">;
}

export function memberLinkDepsFromEnv(env: Env = process.env): MemberLinkDeps {
  return { links: new PostgresConnectorLinks(serverQueryable(() => firmDbFromEnv(env))) };
}

/** The member's links that are on, newest first. */
export function memberLinks(deps: MemberLinkDeps, member: Member): Promise<ConnectorLink[]> {
  return deps.links.listOwned(member.userId, member.firmId);
}

/**
 * A new link for the member. Its secret is in the answer and nowhere else: only the hash is kept, so it can be
 * shown once. "full" at `MEMBER_LINK_MAX` links (one for each assistant is plenty; turn one off to make another).
 */
export async function issueMemberLink(deps: MemberLinkDeps, member: Member, now: Date = new Date()): Promise<{ token: string; link: ConnectorLink } | "full"> {
  if ((await memberLinks(deps, member)).length >= MEMBER_LINK_MAX) return "full";
  const token = newToken();
  const link = await deps.links.issue({ tokenHash: tokenHash(token), kind: "member", ownerId: member.userId, firmId: member.firmId, expiresAt: null, issuedAt: now });
  return { token, link };
}

/** Turns off one of the member's own links. False for anyone else's. */
export function revokeMemberLink(deps: MemberLinkDeps, member: Member, id: string, now: Date = new Date()): Promise<boolean> {
  return deps.links.revokeOwned(id, member.userId, now);
}

/** Whether the person is still a member of the firm (a server lookup, asked on every tool call). */
export async function isFirmMember(env: Env, userId: string, firmId: string): Promise<boolean> {
  const db = await firmDbFromEnv(env);
  if (!db) return false;
  return (await memberOf(db, userId, firmId)) !== null;
}

/**
 * A member's link works only while they are a member of its firm: someone who left the firm has a link that has
 * ended, whether or not anyone turned it off. A demo link, or one already ended, is passed through.
 */
export async function withMembership(
  state: LinkState,
  isMember: (userId: string, firmId: string) => Promise<boolean>,
  /** Turns the link off for good, so rejoining the firm never revives it (a new link is made in Settings). */
  end?: (linkId: string) => Promise<void>,
): Promise<LinkState> {
  if (!state.ok || state.link.kind !== "member") return state;
  const { ownerId, firmId } = state.link;
  if (ownerId && firmId && (await isMember(ownerId, firmId))) return state;
  await end?.(state.link.id).catch(() => undefined);
  return { ok: false, why: "ended", kind: "member" };
}
