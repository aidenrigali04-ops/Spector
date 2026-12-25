"use server";

import { memberPath, onboardingPath, signUpIntent, signUpOpen, type SignUpIntent } from "@/lib/sign-up";
import { firmsOf, recordSession } from "@spector/db";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { authCookieOptions } from "@/lib/auth-cookies";
import {
  atLeast,
  AUTH_TIMING,
  authHash,
  clientIp,
  codeSent,
  countPasswordAttempt,
  countSend,
  normalEmail,
  startCodeAttempt,
  type AttemptAnswer,
  type CodeLimit,
} from "@/lib/auth-limits";
import { firmDbFromEnv } from "@/lib/db";
import { localDataDir } from "@/lib/local-db";
import { openToken, sessionSecret, signToken } from "@/lib/session";
import { supabaseAuthCall, supabaseForRequest } from "@/lib/supabase-auth";
import {
  BAD_CODE_COPY,
  CODE_FORMAT_COPY,
  CODES_SINCE_SEND_COPY,
  CODES_TODAY_COPY,
  EMAIL_COPY,
  NAME_LONG_COPY,
  NAME_MISSING_COPY,
  NEW_CODE_COPY,
  PASSWORD_LONG_COPY,
  PASSWORD_MAX,
  PASSWORD_MIN,
  PASSWORD_MISSING_COPY,
  PASSWORD_SHORT_COPY,
  RESET_NEW_CODE_COPY,
  SEND_FAILED_COPY,
  SIGN_IN_EXPIRED_COPY,
  TOO_MANY_COPY,
  TOO_MANY_SENDS_COPY,
  UNAVAILABLE_COPY,
  WEAK_PASSWORD_COPY,
  WRONG_PASSWORD_COPY,
} from "./sign-in-copy";

/*
 * Real sign-in (Supabase Auth), owner-approved 2026-12-07:
 * - Sign in: email and password, then a code emailed by Supabase (6 to 10 digits), then the session. The password is
 *   checked with a client that keeps nothing, and that session is revoked at once; the session cookie is made only
 *   by the code step. A wrong password, an unknown email and a person with no password answer alike, after the same
 *   minimum time.
 * - Set or reset a password: email, then the emailed code with the new password (at least 12 characters), then the
 *   session. New members (made by the owner's command) have no password and start here.
 * Every step is limited per visitor address and per email (lib/auth-limits.ts) before Supabase is asked.
 */

type Env = Record<string, string | undefined>;

/** The sign-in form: email and password, then the code. `sent` counts the codes asked for (the form waits a minute between). */
export type SignInState =
  | { step: "password"; email?: string; error?: string }
  | { step: "code"; email: string; sent: number; notice?: string; error?: string };

/** The set-or-reset form: an email, then the code with the new password. */
export type PasswordState =
  | { step: "email"; email?: string; error?: string }
  | { step: "code"; email: string; sent: number; notice?: string; error?: string };

/** Sign-up: a name and an email, then the code with a new password. `intent` is carried to onboarding. */
export type SignUpState =
  | { step: "details"; name?: string; email?: string; intent?: SignUpIntent; error?: string }
  | { step: "code"; name: string; email: string; intent?: SignUpIntent; sent: number; notice?: string; error?: string };

const NAME_MAX = 120;
const nameOf = (form: FormData) => String(form.get("name") ?? "").trim().replace(/\s+/g, " ");
// "mode", not "intent": the code step's buttons already use "intent" (resend, back).
const intentOf = (form: FormData): SignUpIntent => signUpIntent(form.get("mode"));

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Supabase Auth's code length is set per project: 6 digits by default, up to 10. */
const CODE = /^\d{6,10}$/;

/** Proof that this browser passed the password step for an email, for the code step: signed, 10 minutes. */
const PASSED_COOKIE = "spector_password_ok";
const PASSED_SECONDS = 10 * 60;

const emailOf = (form: FormData) => normalEmail(String(form.get("email") ?? ""));
/**
 * A code step from client state, its email in the same normal form as a typed one (so case variants share the
 * limits); not found if it isn't a code step with an email.
 */
function codeStepOf<S extends SignInState | PasswordState>(prev: S): Extract<S, { step: "code" }> {
  if (prev.step !== "code") notFound();
  const email = normalEmail(String(prev.email ?? ""));
  if (!EMAIL.test(email)) notFound();
  return { ...(prev as Extract<S, { step: "code" }>), email };
}
const codeOf = (form: FormData) => String(form.get("code") ?? "").replace(/[\s-]+/g, "");

/** Supabase for one call from this visitor, and their address (for the limits). Not found with real sign-in off. */
async function callFor(env: Env): Promise<{ supabase: SupabaseClient; ip: string }> {
  const ip = clientIp(await headers(), env);
  const supabase = supabaseAuthCall(env, ip);
  if (!supabase) notFound();
  return { supabase, ip };
}

const limitCopy = (answer: AttemptAnswer, tooMany = TOO_MANY_COPY) =>
  answer === "limited" ? tooMany : UNAVAILABLE_COPY;

/**
 * Whether the password is this email's, leaving no session behind: the check's session exists only in the
 * keep-nothing client and is revoked (its refresh token) before this returns; its access token is never sent
 * anywhere and is dropped with the client. "wrong" for a wrong password, an unknown email and an account with no
 * password alike (Supabase answers all three with the same 400).
 */
async function passwordCheck(
  supabase: SupabaseClient,
  email: string,
  password: string,
): Promise<"ok" | "wrong" | "failed"> {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  // Only Supabase's 4xx answers mean the credentials (wrong password, unknown email, no password, unconfirmed). A
  // network failure (status 0), a 429 or a 5xx says nothing about them: "isn't working right now".
  const status = error?.status ?? 0;
  if (error || !data.session)
    return status >= 400 && status < 500 && status !== 429 ? "wrong" : "failed";
  const revoked = await supabase.auth.signOut({ scope: "local" });
  return revoked.error ? "failed" : "ok";
}

/**
 * Asks Supabase to email a code to an account (never making one), after Spector's own send limits accepted it. A new
 * code replaces the last, so the reset page's wrong codes "since the last code" start again, before Supabase is
 * asked and whatever it answers: its answer differs for an account in its cooldown and for no account at all.
 */
async function emailCode(
  env: Env,
  supabase: SupabaseClient,
  email: string,
  /** Sign-up only: make the account if the email has none, with this name. An existing account is never changed. */
  create?: { displayName: string },
): Promise<"sent" | "refused"> {
  await codeSent(env, email);
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: create ? { shouldCreateUser: true, data: { display_name: create.displayName } } : { shouldCreateUser: false },
  });
  return error ? "refused" : "sent";
}

async function markPassed(env: Env, email: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const token = signToken(
    { typ: "password_ok", e: authHash(env, `email:${email}`), exp: now + PASSED_SECONDS },
    sessionSecret(env, localDataDir(env)),
  );
  (await cookies()).set(PASSED_COOKIE, token, {
    ...authCookieOptions(env),
    path: "/",
    maxAge: PASSED_SECONDS,
  });
}

async function passedFor(env: Env, email: string): Promise<boolean> {
  const claims = openToken(
    (await cookies()).get(PASSED_COOKIE)?.value,
    sessionSecret(env, localDataDir(env)),
  );
  return (
    claims?.typ === "password_ok" &&
    claims.e === authHash(env, `email:${email}`) &&
    typeof claims.exp === "number" &&
    claims.exp > Math.floor(Date.now() / 1000)
  );
}

const codeLimitCopy: Record<CodeLimit, string> = {
  ip: TOO_MANY_COPY,
  email: TOO_MANY_COPY,
  since_send: CODES_SINCE_SEND_COPY,
  day: CODES_TODAY_COPY,
};

/**
 * Checks an emailed code with the keep-nothing client, then (only then) puts the session in this browser's cookies.
 * Wrong and expired codes read the same for any email, after the same minimum time. Only wrong codes count toward
 * the per-email limits (`startCodeAttempt`).
 */
async function verifyCode(
  env: Env,
  flow: "signin" | "reset",
  supabase: SupabaseClient,
  ip: string,
  email: string,
  token: string,
): Promise<{ session: Session } | { error: string }> {
  if (!CODE.test(token)) return { error: CODE_FORMAT_COPY };
  const attempt = await startCodeAttempt(env, flow, ip, email);
  if (attempt.answer !== "ok")
    return {
      error: attempt.answer === "limited" ? codeLimitCopy[attempt.full ?? "ip"] : UNAVAILABLE_COPY,
    };
  const { data, error } = await atLeast(AUTH_TIMING.codeMs, () =>
    supabase.auth
      .verifyOtp({ email, token, type: "email" })
      .catch(() => ({ data: { session: null }, error: { status: 0 } })),
  );
  if (!error && data.session) {
    await attempt.settle("right");
    return { session: data.session };
  }
  const status = error?.status ?? 0;
  const wrong = status >= 400 && status < 500 && status !== 429;
  await attempt.settle(wrong ? "wrong" : "other");
  if (status === 429) return { error: TOO_MANY_COPY };
  return { error: wrong ? BAD_CODE_COPY : UNAVAILABLE_COPY };
}

/**
 * Makes the browser's session from a checked one, records the sign-in and goes on: a member to the app, anyone else
 * to onboarding (S2), in claim mode when they came to claim a profile. While sign-up is closed there's no onboarding:
 * /sign-in tells them their firm can add them.
 */
async function signInWith(env: Env, checked: SupabaseClient, session: Session, intent?: SignUpIntent): Promise<never> {
  const cookieClient = await supabaseForRequest(env);
  const set = await cookieClient?.auth
    .setSession({ access_token: session.access_token, refresh_token: session.refresh_token })
    .catch(() => null);
  if (!set || set.error) {
    // The browser didn't get it, so nobody may keep it: revoke the checked session (it is in `checked` only).
    await checked.auth.signOut({ scope: "local" }).catch(() => undefined);
    throw new Error(UNAVAILABLE_COPY);
  }
  let member = false;
  try {
    const db = await firmDbFromEnv(env);
    const [found] = db ? await firmsOf(db, session.user.id) : [];
    if (found && db) await recordSession(db, found, "signed_in").catch(() => undefined);
    member = Boolean(found);
  } catch {
    // The session is made; the app's own pages decide what a person without a readable firm sees.
    member = true;
  }
  if (member) redirect(memberPath(intent));
  redirect(signUpOpen(env) ? onboardingPath(intent) : "/sign-in");
}

// --- Sign in -------------------------------------------------------------------------------------

/** The password step: checks the password, then emails a code. */
export async function checkPassword(_prev: SignInState, form: FormData): Promise<SignInState> {
  const env = process.env;
  const { supabase, ip } = await callFor(env);
  const email = emailOf(form);
  const password = String(form.get("password") ?? "");
  if (!EMAIL.test(email)) return { step: "password", email, error: EMAIL_COPY };
  if (!password) return { step: "password", email, error: PASSWORD_MISSING_COPY };
  const allowed = await countPasswordAttempt(env, ip, email);
  if (allowed !== "ok") return { step: "password", email, error: limitCopy(allowed) };
  const checked = await atLeast(AUTH_TIMING.passwordMs, () =>
    passwordCheck(supabase, email, password).catch(() => "failed" as const),
  );
  if (checked === "wrong") return { step: "password", email, error: WRONG_PASSWORD_COPY };
  if (checked === "failed") return { step: "password", email, error: UNAVAILABLE_COPY };
  await markPassed(env, email);
  // The person has shown they hold the account, so from here the answers can say what happened.
  if ((await countSend(env, "signin", ip, email)) !== "ok")
    return { step: "code", email, sent: 1, error: SEND_FAILED_COPY };
  const sent = await emailCode(env, supabase, email).catch(() => "refused" as const);
  return sent === "sent"
    ? { step: "code", email, sent: 1 }
    : { step: "code", email, sent: 1, error: SEND_FAILED_COPY };
}

/** The code step's "Send a new code", for the email whose password was just checked. */
export async function resendSignInCode(prev: SignInState): Promise<SignInState> {
  const env = process.env;
  const step = codeStepOf(prev);
  const email = step.email;
  const { supabase, ip } = await callFor(env);
  if (!(await passedFor(env, email)))
    return { step: "password", email, error: SIGN_IN_EXPIRED_COPY };
  const allowed = await countSend(env, "signin", ip, email);
  if (allowed !== "ok")
    return { ...step, notice: undefined, error: limitCopy(allowed, TOO_MANY_SENDS_COPY) };
  const sent = await emailCode(env, supabase, email).catch(() => "refused" as const);
  if (sent !== "sent") return { ...step, notice: undefined, error: SEND_FAILED_COPY };
  return { step: "code", email, sent: step.sent + 1, notice: NEW_CODE_COPY };
}

/** The code step: only for the email whose password this browser just passed; then signed in. */
export async function verifySignInCode(prev: SignInState, form: FormData): Promise<SignInState> {
  const env = process.env;
  const step = codeStepOf(prev);
  const email = step.email;
  const { supabase, ip } = await callFor(env);
  if (!(await passedFor(env, email)))
    return { step: "password", email, error: SIGN_IN_EXPIRED_COPY };
  const checked = await verifyCode(env, "signin", supabase, ip, email, codeOf(form));
  if ("error" in checked) return { ...step, notice: undefined, error: checked.error };
  (await cookies()).delete(PASSED_COOKIE);
  return signInWith(env, supabase, checked.session, intentOf(form)).catch((e: unknown) => {
    if (e instanceof Error && e.message === UNAVAILABLE_COPY)
      return { ...step, notice: undefined, error: UNAVAILABLE_COPY };
    throw e;
  });
}

// --- Set or reset a password ------------------------------------------------------------------------

/**
 * Emails a code to set a password. The answer is the same whether or not the email has an account, after the same
 * minimum time: Supabase's answer (sent, no such account, or refused) is not shown.
 */
async function sendPasswordCodeTo(env: Env, email: string): Promise<AttemptAnswer> {
  const { supabase, ip } = await callFor(env);
  const allowed = await countSend(env, "reset", ip, email);
  if (allowed !== "ok") return allowed;
  await atLeast(AUTH_TIMING.sendMs, () =>
    emailCode(env, supabase, email).catch(() => "refused" as const),
  );
  return "ok";
}

export async function sendPasswordCode(
  _prev: PasswordState,
  form: FormData,
): Promise<PasswordState> {
  const env = process.env;
  const email = emailOf(form);
  if (!EMAIL.test(email)) {
    await callFor(env);
    return { step: "email", email, error: EMAIL_COPY };
  }
  const sent = await sendPasswordCodeTo(env, email);
  if (sent !== "ok") return { step: "email", email, error: limitCopy(sent, TOO_MANY_SENDS_COPY) };
  return { step: "code", email, sent: 1 };
}

export async function resendPasswordCode(prev: PasswordState): Promise<PasswordState> {
  const env = process.env;
  const step = codeStepOf(prev);
  const email = step.email;
  const sent = await sendPasswordCodeTo(env, email);
  if (sent !== "ok")
    return { ...step, notice: undefined, error: limitCopy(sent, TOO_MANY_SENDS_COPY) };
  return { step: "code", email, sent: step.sent + 1, notice: RESET_NEW_CODE_COPY };
}

/**
 * The code and the new password together: the code is checked with the keep-nothing client, the password set on
 * that session, and only then is the browser signed in. A password Supabase refuses (too weak, or found in a breach)
 * revokes that session and asks for a new code, so a used code never leaves a session behind.
 */
export async function setPasswordWithCode(
  prev: PasswordState,
  form: FormData,
): Promise<PasswordState> {
  const env = process.env;
  const step = codeStepOf(prev);
  const email = step.email;
  const { supabase, ip } = await callFor(env);
  const password = String(form.get("password") ?? "");
  const error = (message: string): PasswordState => ({
    ...step,
    notice: undefined,
    error: message,
  });
  if (password.length < PASSWORD_MIN) return error(PASSWORD_SHORT_COPY);
  if (password.length > PASSWORD_MAX) return error(PASSWORD_LONG_COPY);
  const checked = await verifyCode(env, "reset", supabase, ip, email, codeOf(form));
  if ("error" in checked) return error(checked.error);
  const updated = await supabase.auth
    .updateUser({ password })
    .catch(() => ({ error: { code: "failed", status: 500 } }));
  // The same password again is still the person's password: nothing to change.
  if (updated.error && (updated.error as { code?: string }).code !== "same_password") {
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    return error(
      (updated.error as { code?: string }).code === "weak_password"
        ? WEAK_PASSWORD_COPY
        : UNAVAILABLE_COPY,
    );
  }
  // The session as it stands after the change (Supabase may have refreshed it).
  const current = (await supabase.auth.getSession()).data.session ?? checked.session;
  return signInWith(env, supabase, current).catch((e: unknown) => {
    if (e instanceof Error && e.message === UNAVAILABLE_COPY) return error(UNAVAILABLE_COPY);
    throw e;
  });
}

// --- Sign up (S2) --------------------------------------------------------------------------------

/**
 * Open sign-up: a name and an email, then the emailed code with a new password, then onboarding. It is the set-a-
 * password flow with the account made on the way: the code proves the email first, and the password is set on that
 * session. An email that already has an account gets the same code and the same steps (so the form never says
 * whether an email has an account), its name untouched; finishing signs that person in, and a member goes to the app.
 * Sends and codes count against the set-a-password limits, so sign-up is never a way around them. While sign-up is
 * closed all three steps are not found: hiding the form doesn't stop a request to its action.
 */
export async function startSignUp(_prev: SignUpState, form: FormData): Promise<SignUpState> {
  const env = process.env;
  if (!signUpOpen(env)) notFound();
  const email = emailOf(form);
  const name = nameOf(form);
  const intent = intentOf(form);
  if (!name || [...name].length > NAME_MAX) {
    await callFor(env);
    return { step: "details", email, name, intent, error: name ? NAME_LONG_COPY : NAME_MISSING_COPY };
  }
  if (!EMAIL.test(email)) {
    await callFor(env);
    return { step: "details", email, name, intent, error: EMAIL_COPY };
  }
  const sent = await sendSignUpCodeTo(env, email, name);
  if (sent !== "ok") return { step: "details", email, name, intent, error: limitCopy(sent, TOO_MANY_SENDS_COPY) };
  return { step: "code", email, name, intent, sent: 1 };
}

export async function resendSignUpCode(prev: SignUpState): Promise<SignUpState> {
  if (!signUpOpen(process.env)) notFound();
  const step = signUpCodeStep(prev);
  const sent = await sendSignUpCodeTo(process.env, step.email, step.name);
  if (sent !== "ok") return { ...step, notice: undefined, error: limitCopy(sent, TOO_MANY_SENDS_COPY) };
  return { ...step, sent: step.sent + 1, notice: RESET_NEW_CODE_COPY, error: undefined };
}

/** The code and the password together, as when setting a password; then onboarding (or the app, for a member). */
export async function finishSignUp(prev: SignUpState, form: FormData): Promise<SignUpState> {
  const env = process.env;
  if (!signUpOpen(env)) notFound();
  const step = signUpCodeStep(prev);
  const { supabase, ip } = await callFor(env);
  const password = String(form.get("password") ?? "");
  const error = (message: string): SignUpState => ({ ...step, notice: undefined, error: message });
  if (password.length < PASSWORD_MIN) return error(PASSWORD_SHORT_COPY);
  if (password.length > PASSWORD_MAX) return error(PASSWORD_LONG_COPY);
  const checked = await verifyCode(env, "reset", supabase, ip, step.email, codeOf(form));
  if ("error" in checked) return error(checked.error);
  const updated = await supabase.auth
    .updateUser({ password })
    .catch(() => ({ error: { code: "failed", status: 500 } }));
  if (updated.error && (updated.error as { code?: string }).code !== "same_password") {
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    return error((updated.error as { code?: string }).code === "weak_password" ? WEAK_PASSWORD_COPY : UNAVAILABLE_COPY);
  }
  const current = (await supabase.auth.getSession()).data.session ?? checked.session;
  return signInWith(env, supabase, current, step.intent).catch((e: unknown) => {
    if (e instanceof Error && e.message === UNAVAILABLE_COPY) return error(UNAVAILABLE_COPY);
    throw e;
  });
}

async function sendSignUpCodeTo(env: Env, email: string, name: string): Promise<AttemptAnswer> {
  const { supabase, ip } = await callFor(env);
  const allowed = await countSend(env, "reset", ip, email);
  if (allowed !== "ok") return allowed;
  await atLeast(AUTH_TIMING.sendMs, () =>
    emailCode(env, supabase, email, { displayName: name }).catch(() => "refused" as const),
  );
  return "ok";
}

function signUpCodeStep(prev: SignUpState): Extract<SignUpState, { step: "code" }> {
  if (prev.step !== "code") notFound();
  const email = normalEmail(String(prev.email ?? ""));
  const name = String(prev.name ?? "").trim();
  if (!EMAIL.test(email) || !name || [...name].length > NAME_MAX) notFound();
  return { ...prev, email, name, intent: signUpIntent(prev.intent) };
}
