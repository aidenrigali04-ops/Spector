/*
 * The day each article comes out (owner, 2026-12-23: two a week, not all at once). The library opened with one on each
 * subject. Then one comes out every Tuesday and one every Thursday, on different subjects.
 *
 * An article that states law isn't here: it waits until an attorney has read it. Put their name and the date in its
 * file (`reviewedBy`, `reviewedAt`) and give it the next free day at the end. The ones that quote prices go early,
 * while the prices are fresh. releases.test.ts keeps the count. `lib/release.ts` decides what "out" means where.
 */

export const OPENING_DAY = "2026-12-23";
const OPENING = [
  "check-ai-citations-before-filing",
  "law-practice-management-software",
  "contract-lifecycle-management-software",
  "how-to-redline-a-contract",
  "legal-crm",
  "law-firm-billing-software",
  "best-legal-ai",
];

/** To change the order, swap two names. */
const THEN: readonly (readonly [day: string, slug: string])[] = [
  ["2026-12-29", "harvey-ai-pricing"],
  ["2026-12-31", "matter-management-software"],
  ["2027-01-05", "legal-intake-software"],
  ["2027-01-07", "contract-repository"],
  ["2027-01-12", "legal-calendaring-software"],
  ["2027-01-14", "law-firm-time-tracking-software"],
  ["2027-01-19", "clio-alternatives"],
  ["2027-01-21", "legal-document-automation"],
  ["2027-01-26", "harvey-ai-alternatives"],
  ["2027-01-28", "law-firm-marketing-software"],
  ["2027-02-02", "virtual-receptionist-for-law-firms"],
  ["2027-02-04", "legal-workflow-automation"],
  ["2027-02-09", "ledes-billing"],
  ["2027-02-11", "law-firm-kpis"],
  ["2027-02-16", "legal-document-comparison-software"],
  ["2027-02-18", "legal-tech-ai"],
  ["2027-02-23", "mycase-alternatives"],
  ["2027-02-25", "law-firm-client-intake"],
  ["2027-03-02", "spellbook-ai-pricing"],
  ["2027-03-04", "legal-redlining"],
  ["2027-03-09", "client-portal-for-law-firms"],
  ["2027-03-11", "law-firm-profit-margin"],
  ["2027-03-16", "ai-for-small-law-firms"],
  ["2027-03-18", "law-firm-onboarding"],
  ["2027-03-23", "document-management-for-lawyers"],
  ["2027-03-25", "contract-drafting-ai"],
  ["2027-03-30", "harvey-ai-review"],
  ["2027-04-01", "law-firm-realization-rate"],
  ["2027-04-06", "docusign-for-lawyers"],
  ["2027-04-08", "ai-prompts-for-lawyers"],
  ["2027-04-13", "microsoft-365-vs-google-workspace-for-lawyers"],
  ["2027-04-15", "law-firm-billing-guidelines"],
  ["2027-04-20", "ai-tools-for-paralegals"],
  ["2027-04-22", "engagement-letter-automation"],
];

export const RELEASES: ReadonlyMap<string, string> = new Map([...OPENING.map((slug) => [slug, OPENING_DAY] as const), ...THEN.map(([day, slug]) => [slug, day] as const)]);
