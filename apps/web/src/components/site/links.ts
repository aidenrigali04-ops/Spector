/*
 * Where the public site's buttons go (owner, 2026-12-23). "Start free trial": sign up, onboarding, the workspace.
 * "Create free profile": sign up, the profile's questions, its public link, then the workspace's trial. A button that
 * says Create goes straight to sign-up; `claim` and `claimIntern` are the pages that say what a profile is.
 */
export const SITE_LINKS = {
  startFree: "/sign-up",
  /** The sample firm, open to anyone (S8). */
  demo: "/try",
  claim: "/claim",
  claimIntern: "/claim/interns",
  claimSignUp: "/sign-up?intent=claim",
  internSignUp: "/sign-up?intent=intern",
  signIn: "/sign-in",
  pricing: "/pricing",
  contact: "/contact",
  help: "/help",
  directory: "/lawyers",
  checkLawyer: "/check-a-lawyer",
  /** The part of it that says what Spector's own check is. */
  howWeCheck: "/check-a-lawyer#how",
  interns: "/interns",
  blog: "/blog",
  templates: "/legal-templates",
  /** One citation, or a whole brief, against the page it names (S21). */
  citations: "/citation-checker",
  /** Spector inside the assistant a lawyer already uses: the setup and what it checks. */
  connect: "/connect",
  terms: "/terms",
  privacy: "/privacy",
} as const;

/** The workspace's price and trial (owner, 2026-12-23). Lawyer and intern profiles stay free. */
export const TRIAL_DAYS = 7;
export const PRICE = 195;
export const START_TRIAL = "Start free trial";
export const TRIAL_NOTE = `${TRIAL_DAYS} days free, then $${PRICE} a month. No card needed to start.`;

/** The same offer, as search engines read it. */
export const OFFER = {
  "@type": "Offer",
  price: String(PRICE),
  priceCurrency: "USD",
  description: `A month, after a ${TRIAL_DAYS}-day free trial`,
} as const;

/** A question typed on the landing page waits here (this tab only) until the composer can use it after onboarding. */
export const FIRST_QUESTION_KEY = "spector:first-question";

/** A legal template someone filled in before signing up: which one and their answers. It's added to their firm's templates. */
export const FIRST_TEMPLATE_KEY = "spector:first-template";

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
