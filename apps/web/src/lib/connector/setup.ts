import "server-only";
import { issueDemoLink, peekLink, type LinkDeps } from "./links";

/**
 * The setup page's link: made once per browser and shown again, never reissued while it lives. The browser keeps
 * the link's secret in an httpOnly cookie for the link's seven days; the page is given the whole address to copy.
 */
export const CONNECTOR_COOKIE = "spector_connector";

export type SetupLink =
  | { state: "live"; url: string; daysLeft: number; connected: boolean }
  /** This browser's link has run its seven days (or was switched off). */
  | { state: "ended" }
  | { state: "none" };

const DAY_MS = 86_400_000;

/** Whole days left, counting a started day: 7 when made, 1 in the last 24 hours. */
export const daysLeft = (expiresAt: Date | null, now: Date): number => (expiresAt ? Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / DAY_MS)) : 0);

export const linkUrl = (origin: string, token: string): string => `${origin.replace(/\/+$/, "")}/mcp/${token}`;

/** The link this browser's cookie names, as the page shows it. */
export async function setupLink(deps: Pick<LinkDeps, "links">, cookieToken: string | undefined, origin: string, now: Date = new Date()): Promise<SetupLink> {
  if (!cookieToken) return { state: "none" };
  const state = await peekLink(deps, cookieToken, now);
  if (!state.ok) return state.why === "ended" ? { state: "ended" } : { state: "none" };
  return { state: "live", url: linkUrl(origin, cookieToken), daysLeft: daysLeft(state.link.expiresAt, now), connected: state.link.lastUsedAt !== null };
}

/**
 * This browser's link, made now if it has none. A browser whose link has ended is not given another: it signs in.
 * `token` is set only when a link was just made, for the caller to keep in the cookie until `expiresAt`.
 */
export async function ensureSetupLink(
  deps: LinkDeps,
  cookieToken: string | undefined,
  headers: Headers,
  origin: string,
  now: Date = new Date(),
): Promise<{ link: SetupLink; made?: { token: string; expiresAt: Date } } | "limited" | "unavailable"> {
  let current: SetupLink;
  try {
    current = await setupLink(deps, cookieToken, origin, now);
  } catch {
    return "unavailable";
  }
  if (current.state !== "none") return { link: current };
  const made = await issueDemoLink(deps, headers, now);
  if (typeof made === "string") return made;
  return { link: { state: "live", url: linkUrl(origin, made.token), daysLeft: daysLeft(made.expiresAt, now), connected: false }, made };
}
