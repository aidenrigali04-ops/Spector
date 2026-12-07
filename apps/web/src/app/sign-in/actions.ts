"use server";

import { firmsOf, isSeedPerson, memberOf, recordSession, SEED } from "@spector/db";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { checkStoreFor, checkStoreFromEnv, moveVisitorChecks } from "@/lib/check-store";
import { firmDbFromEnv } from "@/lib/db";
import { siteUrl } from "@/lib/env";
import { localDataDir, localDbFromEnv } from "@/lib/local-db";
import { currentMember, localSignInAllowed, signedIn } from "@/lib/member";
import { supabaseAuthOn, supabaseForRequest } from "@/lib/supabase-auth";
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS, SESSION_MAX_AGE_SECONDS, sessionSecret, signSession } from "@/lib/session";
import { clearVisitor, currentVisitor } from "@/lib/visitor";
import {
  BAD_CODE_COPY,
  CODE_FORMAT_COPY,
  EMAIL_COPY,
  NEW_CODE_COPY,
  SEND_FAILED_COPY,
  TOO_MANY_TRIES_COPY,
} from "./sign-in-copy";

type Env = Record<string, string | undefined>;

/** Local "Sign in as": only the seeded people, only on this computer. Real sign-in replaces it in Phase B. */
export async function signInAs(userId: string): Promise<void> {
  const env = process.env;
  if (!localSignInAllowed(env, (await headers()).get("host"))) notFound();
  if (typeof userId !== "string" || !isSeedPerson(userId)) throw new Error("Only the people listed can sign in here.");
  const db = await localDbFromEnv(env);
  if (!db) notFound();
  const member = await memberOf(db, userId, SEED.firmId);
  if (!member) throw new Error("That person is no longer at the firm.");

  await recordSession(db, member, "signed_in");
  const now = Math.floor(Date.now() / 1000);
  const token = signSession(
    { uid: member.userId, fid: member.firmId, iat: now, exp: now + SESSION_MAX_AGE_SECONDS },
    sessionSecret(env, localDataDir(env)),
  );
  (await cookies()).set(SESSION_COOKIE, token, SESSION_COOKIE_OPTIONS);
  await claimVisitorChecks(env, member);
  redirect("/");
}

/**
 * The checks this browser ran signed out move to the member who just signed in, then the visitor cookie
 * goes. With the firm database (always, for a member here) they leave the local store for the firm's, under
 * the member and unfiled, once (`moveVisitorChecks`); a store that is the same for both (no firm store)
 * re-owns them in one statement, as before. Only the visitor its signed cookie names: a forged or expired
 * one claims nothing. If a store can't be written, the cookie stays so the next sign-in tries again (what
 * already moved is never moved twice).
 */
async function claimVisitorChecks(env: Env, member: { userId: string; firmId: string }): Promise<void> {
  const visitor = await currentVisitor(env);
  if (visitor) {
    try {
      const local = checkStoreFromEnv(env);
      const firm = await checkStoreFor(env, member);
      if (local && firm && firm !== local) {
        // Each check moves on its own; if any failed, the cookie stays so a later sign-in tries those again.
        if ((await moveVisitorChecks(local, firm, visitor)).failed > 0) return;
      } else await local?.reown(visitor, member.userId);
    } catch {
      return;
    }
  }
  await clearVisitor();
}

// ---------------------------------------------------------------------------------------------
// Real sign-in (Supabase Auth): an emailed one-time code, or the link in the same email (/auth/confirm).

/**
 * The email-code form: ask for an email, then for the code sent to it. `sent` counts the codes asked for on the
 * code step (the form waits a minute before offering another); `notice` confirms a new one was sent.
 */
export type CodeFormState =
  | { step: "email"; email?: string; error?: string }
  | { step: "code"; email: string; sent: number; notice?: string; error?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Supabase Auth's code length is set per project: 6 digits by default, up to 10. */
const CODE = /^\d{6,10}$/;

/**
 * Asks Supabase Auth to email a sign-in code (and link) to an email that already has an account; never makes one
 * (no open sign-up). The answer is the same whether or not the email has an account, so the form can't be used to
 * test emails: Supabase refuses an unknown email (422), and limits how often one account is emailed (429,
 * `over_email_send_rate_limit`, which only an account can reach), so both read as "sent". Only a refusal that
 * says nothing about the email shows: too many requests from this address (`over_request_rate_limit`), or Auth
 * being down.
 */
async function requestCode(email: string): Promise<"sent" | "failed"> {
  const supabase = await supabaseForRequest();
  if (!supabase) notFound();
  const site = siteUrl(process.env);
  const { error } = await supabase.auth.signInWithOtp({
    email,
    // The link goes to SPECTOR_SITE_URL, never to an address taken from the request. Unset, Supabase uses its
    // own Site URL setting.
    options: { shouldCreateUser: false, ...(site ? { emailRedirectTo: `${site}/auth/confirm` } : {}) },
  });
  if (!error) return "sent";
  const status = error.status ?? 500;
  if (status >= 500) return "failed";
  if (status === 429 && (error as { code?: string }).code !== "over_email_send_rate_limit") return "failed";
  return "sent";
}

/** The email step: checks the address, asks for a code, then shows the code step. */
export async function sendSignInCode(_prev: CodeFormState, form: FormData): Promise<CodeFormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!EMAIL.test(email)) {
    if (!(await supabaseForRequest())) notFound();
    return { step: "email", email, error: EMAIL_COPY };
  }
  if ((await requestCode(email)) === "failed") return { step: "email", email, error: SEND_FAILED_COPY };
  return { step: "code", email, sent: 1 };
}

/** The code step's "Send a new code": the same request again, for the same email. */
export async function resendSignInCode(prev: CodeFormState): Promise<CodeFormState> {
  if (prev.step !== "code" || !EMAIL.test(prev.email)) notFound();
  if ((await requestCode(prev.email)) === "failed") return { ...prev, notice: undefined, error: SEND_FAILED_COPY };
  return { step: "code", email: prev.email, sent: prev.sent + 1, notice: NEW_CODE_COPY };
}

/**
 * Checks the emailed code; signed in, a member goes to the app and anyone else to /sign-in's "no firm" note. A
 * pasted code keeps its digits only ("123 456", "123-456"). Wrong and expired codes read the same, for any email.
 */
export async function verifySignInCode(prev: CodeFormState, form: FormData): Promise<CodeFormState> {
  const env = process.env;
  const supabase = await supabaseForRequest(env);
  if (!supabase || prev.step !== "code") notFound();
  const token = String(form.get("code") ?? "").replace(/[\s-]+/g, "");
  if (!CODE.test(token)) return { ...prev, notice: undefined, error: CODE_FORMAT_COPY };
  const { data, error } = await supabase.auth.verifyOtp({ email: prev.email, token, type: "email" });
  if (error?.status === 429) return { ...prev, notice: undefined, error: TOO_MANY_TRIES_COPY };
  if (error || !data.user) return { ...prev, notice: undefined, error: BAD_CODE_COPY };
  const db = await firmDbFromEnv(env);
  const [member] = db ? await firmsOf(db, data.user.id) : [];
  if (member && db) await recordSession(db, member, "signed_in").catch(() => undefined);
  redirect(member ? "/" : "/sign-in");
}

/** Signs out: records it, ends the session (Supabase's, or the local cookie) and goes to /sign-in. */
export async function signOut(): Promise<void> {
  const env = process.env;
  if (supabaseAuthOn(env)) {
    const state = await signedIn(env).catch(() => null);
    if (state?.kind === "member") {
      const db = await firmDbFromEnv(env);
      if (db) await recordSession(db, state.member, "signed_out").catch(() => undefined);
    }
    await (await supabaseForRequest(env))?.auth.signOut();
    redirect("/sign-in");
  }
  if (!localSignInAllowed(env, (await headers()).get("host"))) notFound();
  const member = await currentMember();
  const db = await localDbFromEnv(env);
  if (member && db) await recordSession(db, member, "signed_out");
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/sign-in");
}
