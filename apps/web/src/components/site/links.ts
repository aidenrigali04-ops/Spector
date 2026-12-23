/** Where the public site's calls to action go. The flows: landing → sign up → onboarding → dashboard, and
 * claim profile → sign up → onboarding (claim mode) → dashboard (owner, 2026-12-21). */
export const SITE_LINKS = {
  startFree: "/sign-up",
  /** The sample firm, open to anyone (S8). */
  demo: "/try",
  claim: "/claim",
  claimIntern: "/claim/interns",
  claimSignUp: "/sign-up?intent=claim",
  internSignUp: "/sign-up?intent=intern",
  signIn: "/sign-in",
  directory: "/lawyers",
  interns: "/interns",
  blog: "/blog",
  terms: "/terms",
  privacy: "/privacy",
} as const;

/** A question typed on the landing page waits here (this tab only) until the composer can use it after onboarding. */
export const FIRST_QUESTION_KEY = "spector:first-question";

/** What a visitor of the demo was reaching for when they signed up; the new workspace opens there, once. */
export const FIRST_STEP_KEY = "spector:first-step";
export type FirstStep = "clients" | "matters" | "docs" | "agreements" | "invoices" | "calendar" | "meetings" | "team" | "firm";
/** The page for each. A firm of one's own is what onboarding just made, so that one stays on the home page. */
export const FIRST_STEPS: Record<FirstStep, string | null> = {
  clients: "/clients",
  matters: "/matters",
  docs: "/docs",
  agreements: "/agreements",
  invoices: "/invoices",
  calendar: "/calendar",
  meetings: "/meetings",
  team: "/settings/members",
  firm: null,
};
