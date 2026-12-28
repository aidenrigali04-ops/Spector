import "server-only";
import type { RequestState, RequestWants } from "@spector/core/portal";
import type { Queryable } from "@spector/db";
import { cache } from "react";
import { atLeast, AUTH_TIMING, clientIp } from "@/lib/auth-limits";
import { firmDbFromEnv } from "@/lib/db";
import { isPortalAddress, type IntakeForm } from "../intake";
import { call } from "../sql";
import { countPortalJoin, countPortalPassword } from "./limits";
import { hashPassword, whichPassword } from "./password";

/*
 * The client portal's side of the database (Phase 3, Slice 3). A client's account is no member: these run as the app's
 * own connection, and the database's portal functions (which refuse any member) check the session, and decide what it
 * shows. Nothing here reads a client, a matter or an agreement any other way.
 */

/** A firm as its portal shows it: its name, its published brand and its clock. */
export interface PortalFirm extends IntakeForm {
  /** The logo for the brand's own colour, as a data URL. */
  logo_on_brand: string | null;
  time_zone: string;
}

export interface PortalAgreement {
  /** The recipient, since one agreement can reach an address twice. */
  id: string;
  title: string;
  client_id: string;
  /** Theirs to sign or approve; done by them, with others to come; or completed. */
  state: "theirs" | "others" | "completed";
  role: "signer" | "approver" | "cc";
  sent_at: string | null;
  expires_at: string | null;
  completed_at: string | null;
}

export interface PortalUpdate {
  id: string;
  body: string;
  sent_at: string;
  client_id: string;
  matter: { id: string; name: string } | null;
  /** On screen before now. */
  seen: boolean;
}

/** Something the firm asked them for. */
export interface PortalAsk {
  id: string;
  what: string;
  wants: RequestWants;
  state: RequestState;
  from: string | null;
  to: string | null;
  open_until: string;
  client_id: string;
  matter: string;
  /** Theirs again, with a reason to read. */
  sent_back: boolean;
}

export interface PortalHome {
  email: string;
  /** `as` is what this client's lawyer called them. */
  clients: { id: string; name: string; as: string }[];
  /** The first to run out first. Missing for the few minutes before the database knows of requests. */
  requests?: PortalAsk[];
  /** The latest first, updates too. */
  agreements: PortalAgreement[];
  updates: PortalUpdate[];
}

/** Who acts for them, and how to reach them: only what the firm and the lawyer have made public. */
export interface PortalLawyers {
  /** The firm's own. */
  phone: string | null;
  /** `clients` are the ones of theirs this lawyer acts for. */
  lawyers: { name: string; clients: string[]; email: string | null }[];
}

const KEY = /^[0-9a-f]{64}$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function asServer<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
  const db = await firmDbFromEnv();
  if (!db) throw new Error("There is no firm database (set SPECTOR_DATABASE_URL).");
  return db.asServer(fn);
}

/** The firm whose portal is at an address, or null when no firm has published it. Read once for a page and its title. */
export const portalFirm = cache(async (address: string): Promise<PortalFirm | null> => {
  if (!isPortalAddress(address)) return null;
  return asServer((q) => call<PortalFirm | null>(q, "public.portal_firm($1)", [address]));
});

/** What the signed-in person sees; null when nobody is signed in. */
export async function portalHome(address: string, session: string | null): Promise<PortalHome | null> {
  if (!isPortalAddress(address) || !session) return null;
  return asServer((q) => call<PortalHome | null>(q, "public.portal_home($1, $2)", [address, session]));
}

/** Null when nobody is signed in, and when it couldn't be read: the first page is whole without it. */
export async function portalLawyers(address: string, session: string | null): Promise<PortalLawyers | null> {
  if (!isPortalAddress(address) || !session) return null;
  try {
    return await asServer((q) => call<PortalLawyers | null>(q, "public.portal_lawyers($1, $2)", [address, session]));
  } catch (err) {
    console.error("[portal] couldn't read who acts for a client", err);
    return null;
  }
}

/**
 * What a link's page offers: a password to choose; or, signed in as the person it was made for, adding it to what they
 * have, as it is ("yours") or with a new password.
 */
export type LinkOffer = { offer: "open" } | { offer: "yours" | "password"; email: string };

/** Null when the link doesn't open. */
export async function portalLink(address: string, token: string, session: string | null): Promise<LinkOffer | null> {
  if (!isPortalAddress(address) || !KEY.test(token)) return null;
  return asServer((q) => call<LinkOffer | null>(q, "public.portal_link_state($1, $2, $3)", [address, token, session]));
}

/** Where one of their agreements opens; null when it isn't theirs (any more), or nobody is signed in. */
export async function portalAgreementPath(address: string, session: string | null, recipientId: string): Promise<string | null> {
  if (!isPortalAddress(address) || !session || !UUID.test(recipientId)) return null;
  return asServer((q) => call<string | null>(q, "public.portal_agreement($1, $2, $3)", [address, session, recipientId]));
}

/** The portal a signing link's firm has, for the way back to it. */
export async function portalOfLink(token: string): Promise<string | null> {
  if (!KEY.test(token)) return null;
  return asServer((q) => call<string | null>(q, "public.portal_of_link($1)", [token]));
}

export async function portalSeen(address: string, session: string | null, updateIds: readonly string[]): Promise<void> {
  if (!isPortalAddress(address) || !session) return;
  await asServer((q) => q.query("select public.portal_seen($1, $2, $3::uuid[])", [address, session, updateIds.filter((id) => UUID.test(id)).slice(0, 200)]));
}

/** Who is asking, for the limits and the session's record. */
export interface Visitor {
  ip: string;
  userAgent: string | null;
}
export const visitorOf = (headers: Headers): Visitor => ({ ip: clientIp(headers, process.env), userAgent: headers.get("user-agent") });

export interface Session {
  session: string;
  expiresAt: Date;
}
export type SignInAnswer = { ok: true; session: Session } | { ok: false; why: "wrong" | "limited" | "unavailable" };
/** `used`: they have that password here, or had it, and this link needs one that's new. */
export type JoinAnswer = { ok: true; session: Session } | { ok: false; why: "email" | "link" | "used" | "passwordIsEmail" | "limited" | "unavailable" };

interface SessionRow {
  session: string;
  expires_at: string;
}
const sessionOf = (r: SessionRow): Session => ({ session: r.session, expiresAt: new Date(r.expires_at) });
const unavailable = (what: string, err: unknown) => {
  console.error(`[spector] ${what}`, err);
  return { ok: false, why: "unavailable" } as const;
};

/** A password an address has, or has had, at a firm's portal: the account it's for, and its hash. */
interface Known {
  id: string;
  hash: string;
}
const hashes = (known: readonly Known[]) => known.map((k) => k.hash);
/** The one this password is, of those an address has. With none, the same work, and no. */
const sameAs = async <T extends Known>(password: string, known: readonly T[]): Promise<T | null> => known[await whichPassword(password, hashes(known))] ?? null;
const startSession = (address: string, account: string, visitor: Visitor) =>
  asServer((q) => call<SessionRow | null>(q, "public.portal_sign_in($1, $2, $3, $4)", [address, account, visitor.ip, visitor.userAgent]));

/** Every answer takes as long, so none of them says whether an address has an account. */
export function signInToPortal(address: string, email: string, password: string, visitor: Visitor): Promise<SignInAnswer> {
  return atLeast(AUTH_TIMING.passwordMs, async () => {
    if (!isPortalAddress(address)) return { ok: false, why: "wrong" };
    const counted = await countPortalPassword(process.env, address, email, visitor.ip);
    if (counted !== "ok") return { ok: false, why: counted };
    try {
      const known = await sameAs(password, await asServer((q) => call<Known[]>(q, "public.portal_passwords($1, $2)", [address, email])));
      const session = known && (await startSession(address, known.id, visitor));
      return session ? { ok: true, session: sessionOf(session) } : { ok: false, why: "wrong" };
    } catch (err) {
      return unavailable("A client couldn't sign in to their portal", err);
    }
  });
}

/** Whose a link is, and every password they've had here. `kept`: it still signs in, and takes this link as it is. */
type LinkPasswords = { email: string; passwords: (Known & { kept: boolean })[] } | { error: "link" | "email" };

/** The first time, or after forgetting: the link, the email address it was made for and a password of their own. */
export async function joinPortal(address: string, token: string, email: string, password: string, visitor: Visitor): Promise<JoinAnswer> {
  if (!isPortalAddress(address) || !KEY.test(token)) return { ok: false, why: "link" };
  const counted = await countPortalJoin(process.env, visitor.ip);
  if (counted !== "ok") return { ok: false, why: counted };
  try {
    const asked = await asServer((q) => call<LinkPasswords>(q, "public.portal_link_passwords($1, $2, $3)", [address, token, email]));
    if ("error" in asked) return { ok: false, why: asked.error };
    const known = await sameAs(password, asked.passwords);
    if (known) {
      // Not a new password but one they have: they're signed in with it, and the link is added to what it opens.
      if (!known.kept) return { ok: false, why: "used" };
      const session = await startSession(address, known.id, visitor);
      const added = session && (await takePortalLink(address, session.session, token)) === "added";
      return added ? { ok: true, session: sessionOf(session) } : { ok: false, why: "link" };
    }
    const hash = await hashPassword(password, hashes(asked.passwords));
    const r = await asServer((q) =>
      call<SessionRow | { error: "link" }>(q, "public.portal_join($1, $2, $3, $4, $5, $6)", [address, token, email, hash, visitor.ip, visitor.userAgent]),
    );
    return "error" in r ? { ok: false, why: "link" } : { ok: true, session: sessionOf(r) };
  } catch (err) {
    return unavailable("A client couldn't use their link to the portal", err);
  }
}

/**
 * A link opened by someone signed in already: added to what their account opens. "password": they have to choose a new
 * one with it. "link": it doesn't open, or was made for someone else.
 */
export async function takePortalLink(address: string, session: string, token: string): Promise<"added" | "password" | "link"> {
  if (!isPortalAddress(address) || !KEY.test(token)) return "link";
  const r = await asServer((q) => call<{ added: true } | { error: "password" | "link" }>(q, "public.portal_take_link($1, $2, $3)", [address, session, token]));
  return "error" in r ? r.error : "added";
}

/** The same, with a new password for everything their account opens: every other browser is signed out. */
export async function takeWithPassword(address: string, session: string, token: string, password: string, visitor: Visitor): Promise<JoinAnswer> {
  if (!isPortalAddress(address) || !KEY.test(token)) return { ok: false, why: "link" };
  const counted = await countPortalJoin(process.env, visitor.ip);
  if (counted !== "ok") return { ok: false, why: counted };
  try {
    const asked = await asServer((q) => call<LinkPasswords>(q, "public.portal_link_passwords($1, $2, null, $3)", [address, token, session]));
    if ("error" in asked) return { ok: false, why: "link" };
    if (password.trim().toLowerCase() === asked.email) return { ok: false, why: "passwordIsEmail" };
    if (await sameAs(password, asked.passwords)) return { ok: false, why: "used" };
    const hash = await hashPassword(password, hashes(asked.passwords));
    const r = await asServer((q) =>
      call<SessionRow | { error: "link" }>(q, "public.portal_take_link($1, $2, $3, $4, $5, $6)", [address, session, token, hash, visitor.ip, visitor.userAgent]),
    );
    return "error" in r ? { ok: false, why: "link" } : { ok: true, session: sessionOf(r) };
  } catch (err) {
    return unavailable("A client couldn't choose a new password with their link", err);
  }
}

export async function signOutOfPortal(session: string | null): Promise<void> {
  if (!session) return;
  await asServer((q) => q.query("select public.portal_sign_out($1)", [session]));
}
