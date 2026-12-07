"use server";

import { firmsOf, isSeedPerson, memberOf, recordSession, SEED } from "@spector/db";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { checkStoreFor, checkStoreFromEnv, moveVisitorChecks } from "@/lib/check-store";
import { firmDbFromEnv } from "@/lib/db";
import { localDataDir, localDbFromEnv } from "@/lib/local-db";
import { currentMember, localSignInAllowed, signedIn } from "@/lib/member";
import { supabaseAuthOn, supabaseForRequest } from "@/lib/supabase-auth";
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS, SESSION_MAX_AGE_SECONDS, sessionSecret, signSession } from "@/lib/session";
import { clearVisitor, currentVisitor } from "@/lib/visitor";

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

/** The email-code form: ask for an email, then for the code sent to it. */
export type CodeFormState = { step: "email"; error?: string } | { step: "code"; email: string; error?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SEND_FAILED_COPY = "The code couldn't be sent right now. Wait a minute and try again.";
const BAD_CODE_COPY = "That code didn't work. Check it, or go back and send a new one.";

/** This site's origin, for the link in the email (Supabase only sends to addresses on its allow list). */
async function origin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * Sends a sign-in code (and link) to an email that already has an account; never makes one (no open sign-up).
 * The answer is the same whether or not the email has an account, so the form can't be used to test emails.
 */
export async function sendSignInCode(_prev: CodeFormState, form: FormData): Promise<CodeFormState> {
  const supabase = await supabaseForRequest();
  if (!supabase) notFound();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!EMAIL.test(email)) return { step: "email", error: "Enter your work email." };
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: `${await origin()}/auth/confirm` },
  });
  // Too many tries, or Auth down: say so. An email with no account is answered like any other.
  if (error && (error.status === 429 || (error.status ?? 500) >= 500)) return { step: "email", error: SEND_FAILED_COPY };
  return { step: "code", email };
}

/** Checks the emailed code; signed in, a member goes to the app and anyone else to /sign-in's "no firm" note. */
export async function verifySignInCode(prev: CodeFormState, form: FormData): Promise<CodeFormState> {
  const env = process.env;
  const supabase = await supabaseForRequest(env);
  if (!supabase || prev.step !== "code") notFound();
  const token = String(form.get("code") ?? "").replace(/\s+/g, "");
  if (!/^\d{6,10}$/.test(token)) return { ...prev, error: BAD_CODE_COPY };
  const { data, error } = await supabase.auth.verifyOtp({ email: prev.email, token, type: "email" });
  if (error || !data.user) return { ...prev, error: BAD_CODE_COPY };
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
