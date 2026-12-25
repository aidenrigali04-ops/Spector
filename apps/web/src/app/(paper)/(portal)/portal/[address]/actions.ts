"use server";

import { REQUEST_WORDS_MAX } from "@spector/core/portal";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { ANSWER_COPY, EMPTY_FORM, NOTHING_SENT, PASSWORD_MIN, PORTAL_COPY, PORTAL_PASSWORD_MAX, type AnswerState, type PortalFormState } from "@/components/portal/forms";
import { normalEmail } from "@/lib/auth-limits";
import { isPortalAddress } from "@/server/intake";
import { joinPortal, portalSeen, signInToPortal, signOutOfPortal, takePortalLink, takeWithPassword, visitorOf, type JoinAnswer } from "@/server/portal/client";
import { dropPortalSession, keepPortalSession, readPortalSession } from "@/server/portal/cookie";
import { placeIn, sendRequest, type RequestAnswer } from "@/server/portal/requests";

/*
 * What a client does at their firm's portal. They have no staff account: who they are is the session in their browser,
 * which the database checks each time. The forms work before the page's scripts do, so each carries where it was sent
 * from (SentFrom) rather than an action bound to it.
 */

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const text = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};
const typed = (form: FormData) => ({ email: normalEmail(text(form, "email")).slice(0, 320), password: text(form, "password") });
/** The portal, the link they came by, and what the firm asked them for when that's where they were going: signed in, they go on to it. */
const sentFrom = (form: FormData) => ({ address: text(form, "address"), token: text(form, "token"), to: text(form, "to") || null });
const refused = (email: string, field: "email" | "password" | null, message: string): PortalFormState => ({ email, error: { field, message } });
/** What's wrong with a new password, before anything is asked. */
const badPassword = (password: string): string | null =>
  password.length < PASSWORD_MIN ? PORTAL_COPY.passwordShort : password.length > PORTAL_PASSWORD_MAX ? PORTAL_COPY.passwordLong : null;

/** A link used with a password: signed in, or what the form says. */
async function finish(address: string, to: string | null, email: string, r: JoinAnswer): Promise<PortalFormState> {
  if (r.ok) {
    await keepPortalSession(address, r.session.session, r.session.expiresAt);
    redirect(placeIn(address, to));
  }
  if (r.why === "link") return { ...EMPTY_FORM, closed: true };
  if (r.why === "email") return refused(email, "email", PORTAL_COPY.otherEmail);
  return refused(email, r.why === "used" || r.why === "passwordIsEmail" ? "password" : null, PORTAL_COPY[r.why]);
}

/** Where a link leads someone signed in: where they were going, or its own page when it needs a new password from them. */
async function takenTo(address: string, session: string, token: string, to: string | null): Promise<string> {
  const r = await takePortalLink(address, session, token);
  if (r === "password") return joinPath(address, token, to);
  // What they were going to says for itself when it isn't open to them.
  return r === "added" || to !== null ? placeIn(address, to) : `/portal/${address}?link=other`;
}
const joinPath = (address: string, token: string, to: string | null) => `/portal/${address}/join/${token}${to === null ? "" : `?to=${encodeURIComponent(to)}`}`;

/** Signs in; with a link, takes it too. */
export async function signIn(_prev: PortalFormState, form: FormData): Promise<PortalFormState> {
  const { address, token, to } = sentFrom(form);
  const { email, password } = typed(form);
  if (!EMAIL.test(email)) return refused(email, "email", PORTAL_COPY.email);
  if (!password) return refused(email, "password", PORTAL_COPY.passwordMissing);
  if (password.length > PORTAL_PASSWORD_MAX) return refused(email, "password", PORTAL_COPY.wrong);
  const r = await signInToPortal(address, email, password, visitorOf(await headers()));
  if (!r.ok) return refused(email, r.why === "wrong" ? "password" : null, PORTAL_COPY[r.why]);
  const { session, expiresAt } = r.session;
  await keepPortalSession(address, session, expiresAt);
  redirect(token ? await takenTo(address, session, token, to) : placeIn(address, to));
}

/** The first time, or after forgetting: the address the link was made for, and a password of their own. */
export async function join(_prev: PortalFormState, form: FormData): Promise<PortalFormState> {
  const { address, token, to } = sentFrom(form);
  const { email, password } = typed(form);
  if (!EMAIL.test(email)) return refused(email, "email", PORTAL_COPY.email);
  const bad = badPassword(password) ?? (password.trim().toLowerCase() === email ? PORTAL_COPY.passwordIsEmail : null);
  if (bad) return refused(email, "password", bad);
  return finish(address, to, email, await joinPortal(address, token, email, password, visitorOf(await headers())));
}

/** A new link, opened in a browser already signed in as the person it was made for. */
export async function takeLink(_prev: void, form: FormData): Promise<void> {
  const { address, token, to } = sentFrom(form);
  if (!isPortalAddress(address)) return;
  const session = await readPortalSession();
  // Signed out since: the link's page asks who they are.
  redirect(session ? await takenTo(address, session, token, to) : joinPath(address, token, to));
}

/** The same, with a new password for everything they see here. */
export async function newPassword(_prev: PortalFormState, form: FormData): Promise<PortalFormState> {
  const { address, token, to } = sentFrom(form);
  const { password } = typed(form);
  const bad = badPassword(password);
  if (bad) return refused("", "password", bad);
  if (!isPortalAddress(address)) return { ...EMPTY_FORM, closed: true };
  const session = await readPortalSession();
  if (!session) redirect(joinPath(address, token, to));
  return finish(address, to, "", await takeWithPassword(address, session, token, password, visitorOf(await headers())));
}

export async function signOut(address: string): Promise<void> {
  if (!isPortalAddress(address)) return;
  await signOutOfPortal(await readPortalSession());
  await dropPortalSession(address);
  redirect(`/portal/${address}`);
}

/** These were on their screen: the firm sees them as delivered. */
export async function seen(address: string, updateIds: string[]): Promise<void> {
  if (!Array.isArray(updateIds)) return;
  await portalSeen(address, await readPortalSession(), updateIds.filter((id) => typeof id === "string"));
}

const ANSWERS: ReadonlySet<string> = new Set<RequestAnswer>(["files", "answer", "none", "help"]);

/** What they send for something the firm asked for, or say about it. */
export async function sendAnswer(_prev: AnswerState, form: FormData): Promise<AnswerState> {
  const { address, to: id } = sentFrom(form);
  const kind = text(form, "kind") as RequestAnswer;
  if (id === null || !ANSWERS.has(kind)) return NOTHING_SENT;
  const words = text(form, "words").slice(0, REQUEST_WORDS_MAX);
  if ((kind === "answer" || kind === "help") && !words.trim()) return { error: ANSWER_COPY[kind], words };
  const covers: Record<string, "all" | "part"> = {};
  for (const [name, value] of form) if (name.startsWith("covers:") && (value === "all" || value === "part")) covers[name.slice("covers:".length)] = value;
  try {
    const sent = await sendRequest(address, await readPortalSession(), id, kind, words, covers);
    refresh();
    return sent ? NOTHING_SENT : { error: ANSWER_COPY.changed, words };
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] What a client sent didn't go through", err);
    return { error: ANSWER_COPY.unavailable, words };
  }
}
