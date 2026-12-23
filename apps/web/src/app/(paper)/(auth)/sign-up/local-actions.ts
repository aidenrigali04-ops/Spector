"use server";

import { createLocalPerson } from "@spector/db";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { localDbFromEnv } from "@/lib/local-db";
import { localSignInAllowed } from "@/lib/member";
import { startLocalOnboarding } from "@/lib/onboarding";
import { onboardingPath, signUpIntent, signUpOpen } from "@/lib/sign-up";
import { EMAIL_COPY, NAME_LONG_COPY, NAME_MISSING_COPY } from "../sign-in/sign-in-copy";
import { LOCAL_TAKEN_COPY } from "./sign-up-copy";

export type LocalSignUpState = { name?: string; email?: string; error?: string; taken?: boolean };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Local sign-up (S2), on this computer only: makes the account in PGlite with no email or password (there is no mail
 * here), then onboarding. An email that already finished onboarding is told to sign in; one that didn't carries on.
 */
export async function signUpLocal(_prev: LocalSignUpState, form: FormData): Promise<LocalSignUpState> {
  const env = process.env;
  if (!localSignInAllowed(env, (await headers()).get("host")) || !signUpOpen(env)) notFound();
  const db = await localDbFromEnv(env);
  if (!db) notFound();
  const name = String(form.get("name") ?? "").trim().replace(/\s+/g, " ");
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!name) return { name, email, error: NAME_MISSING_COPY };
  if ([...name].length > 120) return { name, email, error: NAME_LONG_COPY };
  if (!EMAIL.test(email)) return { name, email, error: EMAIL_COPY };
  const made = await createLocalPerson(db, { email, name });
  if (made === "has-firm") return { name, email, error: LOCAL_TAKEN_COPY, taken: true };
  await startLocalOnboarding(env, made.userId);
  redirect(onboardingPath(signUpIntent(form.get("mode"))));
}
