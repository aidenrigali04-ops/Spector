import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { PostgresAttemptLimiter, PostgresConnectorLinks, serverQueryable, type AttemptLimit, type ConnectorLink, type ConnectorLinkKind } from "@spector/db";
import { addressKey, authHash, clientIp } from "@/lib/auth-limits";
import { firmDbFromEnv } from "@/lib/db";
import { DEMO_DAYS } from "./settings";

export { linkRunScope } from "@/lib/shared-stores";

type Env = Record<string, string | undefined>;

/**
 * Connector links: the personal address a lawyer adds to their AI assistant. The link's last path segment is its
 * secret; only its SHA-256 is stored (32 random bytes, so a plain hash is enough: there is nothing to guess).
 */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** An ended link still says which kind it was, so its owner is told the right way back. */
export type LinkState = { ok: true; link: ConnectorLink } | { ok: false; why: "unknown" | "ended"; kind?: ConnectorLinkKind };

/** A link that was revoked, or whose last second has passed, has ended. */
export function linkState(link: ConnectorLink | null, now: Date): LinkState {
  if (!link) return { ok: false, why: "unknown" };
  if (link.revokedAt !== null) return { ok: false, why: "ended", kind: link.kind };
  if (link.expiresAt !== null && link.expiresAt.getTime() <= now.getTime()) return { ok: false, why: "ended", kind: link.kind };
  return { ok: true, link };
}

/** Demo links one address may make in a day. */
export const CONNECTOR_LINK_LIMIT: AttemptLimit = { max: 3, windowSeconds: 86_400 };

export interface LinkDeps {
  links: Pick<PostgresConnectorLinks, "issue" | "byTokenHash" | "touch" | "logCall" | "revoke">;
  /** Counts an attempt in `bucket`; false at the limit. Throws when the limiter can't be reached. */
  tryAttempt(bucket: string, limit: AttemptLimit, now: Date): Promise<boolean>;
  /** The address a request came from (`clientIp`). */
  address(headers: Headers): string;
  /** A keyed hash (`authHash`), so the limiter's table never holds an address. */
  hash(value: string): string;
}

/** The limiter's bucket for an address: one of its own key forms, with a hash no sign-in bucket shares. */
export function connectorLinkBucket(deps: Pick<LinkDeps, "hash">, ip: string): string {
  return `send:ip:${deps.hash(`connector-link:ip:${addressKey(ip)}`)}`;
}

export function linkDepsFromEnv(env: Env = process.env): LinkDeps {
  const q = serverQueryable(() => firmDbFromEnv(env));
  const limiter = new PostgresAttemptLimiter(q);
  return {
    links: new PostgresConnectorLinks(q),
    tryAttempt: (bucket, limit, now) => limiter.tryAttempt(bucket, limit, now),
    address: (headers) => clientIp(headers, env),
    hash: (value) => authHash(env, value),
  };
}

/**
 * A new demo link: no account, 7 days. "limited" once the address has made its links for the day; "unavailable"
 * when the limiter or the store can't be reached (a link is never made uncounted).
 */
export async function issueDemoLink(deps: LinkDeps, headers: Headers, now: Date = new Date()): Promise<{ token: string; expiresAt: Date } | "limited" | "unavailable"> {
  try {
    if (!(await deps.tryAttempt(connectorLinkBucket(deps, deps.address(headers)), CONNECTOR_LINK_LIMIT, now))) return "limited";
    const token = newToken();
    const expiresAt = new Date(now.getTime() + DEMO_DAYS * 86_400_000);
    await deps.links.issue({ tokenHash: tokenHash(token), kind: "demo", ownerId: null, expiresAt, issuedAt: now });
    return { token, expiresAt };
  } catch {
    return "unavailable";
  }
}

/** The link a token names, without recording a use (the setup page reading its own link). */
export async function peekLink(deps: Pick<LinkDeps, "links">, token: string, now: Date = new Date()): Promise<LinkState> {
  if (!TOKEN.test(token)) return { ok: false, why: "unknown" };
  return linkState(await deps.links.byTokenHash(tokenHash(token)), now);
}

/** The link a token names; a live link's use is recorded (the setup page shows "Connected" from it). */
export async function resolveLink(deps: Pick<LinkDeps, "links">, token: string, now: Date = new Date()): Promise<LinkState> {
  const state = await peekLink(deps, token, now);
  // A use that can't be recorded never fails the call.
  if (state.ok) await deps.links.touch(state.link.id, now).catch(() => undefined);
  return state;
}
