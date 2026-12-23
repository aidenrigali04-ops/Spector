/*
 * Why someone is signing up, carried from the claim pages through sign-up, sign-in and onboarding (S2, S5). Browser-safe.
 */

import { HOME_PATH } from "./site-routing";

/** Why someone is signing up: to claim a lawyer's page or a law student's, or just to use Spector. */
export type SignUpIntent = "claim" | "intern" | undefined;

/** The intent in a query or a form field; anything unknown is none. */
export function signUpIntent(raw: unknown): SignUpIntent {
  return raw === "claim" || raw === "intern" ? raw : undefined;
}

/** Whether this role has a page to claim: a lawyer's or a law student's. */
export const canClaim = (role: unknown) => role === "attorney" || role === "student";

/** Where someone already in a firm goes: the app, or their profile when they came to claim it. */
export function memberPath(intent: SignUpIntent): string {
  return intent ? "/settings/profile?claim=1" : HOME_PATH;
}

/** Where a new page's link is, once onboarding made it (S13). */
export const PAGE_DONE_PATH = "/onboarding/done";

/** Where a new person goes after sign-up: onboarding, which remembers what they came for. */
export function onboardingPath(intent: SignUpIntent): string {
  return intent ? `/onboarding?intent=${intent}` : "/onboarding";
}
