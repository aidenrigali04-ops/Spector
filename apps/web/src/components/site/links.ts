/** Where the public site's calls to action go. The flows: landing → sign up → onboarding → dashboard, and
 * claim profile → sign up → onboarding (claim mode) → dashboard (owner, 2026-12-21). */
export const SITE_LINKS = {
  startFree: "/sign-up",
  claim: "/claim",
  claimIntern: "/claim/interns",
  claimSignUp: "/sign-up?intent=claim",
  internSignUp: "/sign-up?intent=intern",
  signIn: "/sign-in",
  directory: "/lawyers",
  interns: "/interns",
} as const;

/** A question typed on the landing page waits here (this tab only) until the composer can use it after onboarding. */
export const FIRST_QUESTION_KEY = "spector:first-question";
