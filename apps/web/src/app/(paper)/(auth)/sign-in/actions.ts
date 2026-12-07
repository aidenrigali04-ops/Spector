"use server";

import type { Database } from "@spector/db";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { safeNext } from "@/lib/supabase-config";
import { actorFor, auditForActor } from "@/server/audit";
import { createSupabase } from "@/server/supabase";
import type { SignInState } from "./state";
import { factorStep, isDeadSession } from "./steps";

const Email = z.string().trim().toLowerCase().pipe(z.email().max(320));
const Code = z.string().trim().regex(/^\d{6}$/);
const FactorId = z.uuid();

type Supabase = SupabaseClient<Database>;

async function sendCode(email: string, resent: boolean): Promise<SignInState> {
  const supabase = await createSupabase();
  // Start clean: a session left over from someone removed from Spector, or from another person on
  // this browser, goes before the new code does.
  await supabase.auth.signOut({ scope: "local" });
  const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  if (error?.code === "over_email_send_rate_limit" || error?.status === 429) {
    return { step: resent ? "code" : "email", email, error: "Too many codes went to this address. Wait a minute, then try again." };
  }
  // An address without an account fails here too (otp_disabled). The answer is the same either
  // way, so the page never tells a stranger who has a Spector account.
  if (error && error.code !== "otp_disabled" && error.code !== "user_not_found" && error.code !== "signup_disabled") {
    console.error("[spector] Could not send a sign-in code", error.code ?? error.status);
    return { step: resent ? "code" : "email", email, error: "Spector couldn't send a code just now. Try again in a moment." };
  }
  return { step: "code", email, resent };
}

async function startEnrollment(supabase: Supabase): Promise<SignInState> {
  // Clear set-ups that were started and abandoned, so the name stays free and the list stays short.
  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const f of factors?.all ?? []) {
    if (f.factor_type === "totp" && f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: "Authenticator app",
    issuer: "Spector",
  });
  if (error) {
    console.error("[spector] Could not start authenticator set-up", error.code ?? error.status);
    return { step: "setup", error: "Spector couldn't start the set-up. Try again." };
  }
  return { step: "enroll", factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

async function finishSignIn(supabase: Supabase, enrolled: boolean, next: string): Promise<SignInState> {
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (claims) {
    try {
      const actor = await actorFor(claims.sub, typeof claims.email === "string" ? claims.email : null);
      if (enrolled) {
        await auditForActor(actor, {
          action: "auth.mfa_enrolled",
          summary: "Set up an authenticator app for two-step sign-in",
        });
      }
      await auditForActor(actor, {
        action: "auth.signed_in",
        summary: "Signed in",
        details: { method: "email_code_and_authenticator" },
      });
    } catch (err) {
      console.error("[spector] Could not audit a sign-in", err);
    }
  }
  // The page loads it afresh rather than the router moving there: see the "done" step.
  return { step: "done", next: safeNext(next) };
}

/** One step of signing in. The form says which step it is in its `intent` field. */
export async function advance(prev: SignInState, form: FormData): Promise<SignInState> {
  return { ...(await step(prev, form)), n: (prev.n ?? 0) + 1 };
}

async function step(prev: SignInState, form: FormData): Promise<SignInState> {
  const intent = form.get("intent");
  const next = String(form.get("next") ?? "/");

  switch (intent) {
    case "send":
    case "resend": {
      const email = Email.safeParse(form.get("email"));
      if (!email.success) return { step: "email", email: String(form.get("email") ?? ""), error: "Enter your work email, like name@firm.com." };
      return sendCode(email.data, intent === "resend");
    }

    case "verify": {
      const email = Email.safeParse(form.get("email"));
      if (!email.success) return { step: "email" };
      const code = Code.safeParse(form.get("code"));
      if (!code.success) return { step: "code", email: email.data, error: "Enter the 6-digit code from the email." };
      const supabase = await createSupabase();
      const { error } = await supabase.auth.verifyOtp({ email: email.data, token: code.data, type: "email" });
      if (error) {
        return {
          step: "code",
          email: email.data,
          error: "That code didn't work. Codes work once and expire after an hour; send a new one if you need it.",
        };
      }
      return factorStep(supabase);
    }

    case "setup":
      return startEnrollment(await createSupabase());

    case "totp":
    case "enroll": {
      const factorId = FactorId.safeParse(form.get("factorId"));
      if (!factorId.success) return { step: "email" };
      const code = Code.safeParse(form.get("code"));
      const retry: SignInState = prev.step === "enroll" || prev.step === "totp" ? prev : { step: "totp", factorId: factorId.data };
      if (!code.success) return { ...retry, error: "Enter the 6-digit code your authenticator app shows." };

      const supabase = await createSupabase();
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factorId.data, code: code.data });
      if (error) {
        if (isDeadSession(error)) return { step: "email" };
        return { ...retry, error: "That code didn't match. Enter the code your app shows now; it changes every 30 seconds." };
      }
      return finishSignIn(supabase, intent === "enroll", next);
    }

    case "restart": {
      const supabase = await createSupabase();
      await supabase.auth.signOut({ scope: "local" });
      return { step: "email" };
    }

    default:
      return prev;
  }
}
