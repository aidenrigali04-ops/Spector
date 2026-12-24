import type { SignUpIntent } from "@/lib/sign-up";
import { SITE_LINKS, START_TRIAL, TRIAL_DAYS, TRIAL_NOTE } from "@/components/site/links";

/** Sign-up's heading and the line under it (S2), for a new workspace or for claiming a profile (S5 adds its steps). */
export function signUpHeading(intent: SignUpIntent): { title: string; lead: string } {
  if (intent === "claim") return { title: "Create your free profile", lead: "Start with your account. Your public page is next, in about two minutes." };
  if (intent === "intern") return { title: "Create your intern profile", lead: "Start with your account. Your page is next, in about two minutes. It’s free." };
  return { title: "Start your free trial", lead: TRIAL_NOTE };
}

/** The same page before the owner opens sign-up: it says so, and offers to write when it opens. */
export function signUpClosed(intent: SignUpIntent): { title: string; lead: string } {
  const when = intent === "claim" ? "you can create your free profile" : intent === "intern" ? "you can create your intern profile" : `you can start your ${TRIAL_DAYS} days free`;
  return { title: "Sign-up isn’t open yet", lead: `Leave your email and we’ll write to you when ${when}.` };
}

/** The button that makes the account: a trial starts with it, and a public page is made after it. */
export const signUpSubmit = (intent: SignUpIntent) => (intent ? "Create account" : START_TRIAL);

/** From sign-in to sign-up, for someone new, keeping what they came for. */
export function signUpLink(intent: SignUpIntent): { href: string; label: string } {
  if (intent === "claim") return { href: SITE_LINKS.claimSignUp, label: "Create your free profile" };
  if (intent === "intern") return { href: SITE_LINKS.internSignUp, label: "Create your intern profile" };
  return { href: SITE_LINKS.startFree, label: START_TRIAL };
}

export const LOCAL_SIGN_UP_NOTE =
  "Local testing: no email or password on this computer. Real sign-up emails a code and asks for a password.";
export const LOCAL_TAKEN_COPY = "That email already has an account here. Sign in instead.";
