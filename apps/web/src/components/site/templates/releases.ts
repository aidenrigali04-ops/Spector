/*
 * The day each template comes out (owner, 2026-12-23: not all at once). The library opened with five or more on every
 * shelf. Eight more come out each Monday, a few shelves at a time, in the order people need them.
 *
 * A template says things about the law, so it gets a day only once each of them has been looked up. A new one starts in
 * WAITING with what to check. When that's done, take it out of WAITING and add it to a Monday after the last.
 * releases.test.ts keeps the count. `lib/release.ts` decides what "out" means where.
 */

/** Every template that another page of the site opens by name is one of these. */
export const OPENING_DAY = "2026-12-23";
const OPENING = [
  "founders-agreement founder-stock-purchase 83b-election certificate-of-incorporation llc-operating-agreement safe seed-term-sheet stock-option-plan",
  "mutual-nda letter-of-intent consulting-agreement independent-contractor-agreement bill-of-sale",
  "offer-letter employment-agreement remote-work-agreement severance-agreement nanny-agreement",
  "saas-agreement software-development-agreement website-terms privacy-policy ai-vendor-terms",
  "photography-contract influencer-agreement photo-release band-agreement logo-design-agreement",
  "residential-lease sublease-agreement roommate-agreement notice-to-vacate commercial-lease quitclaim-deed warranty-deed home-improvement-contract",
  "prenuptial-agreement cohabitation-agreement separation-agreement parenting-plan child-travel-consent",
  "last-will certificate-of-trust pet-trust transfer-on-death-deed funeral-wishes power-of-attorney health-care-proxy hipaa-authorization limited-power-of-attorney digital-assets small-estate-affidavit",
  "federal-complaint answer notice-of-appearance discovery-plan initial-disclosures interrogatories affidavit",
  "engagement-letter-hourly flat-fee-agreement client-intake-form declination-letter ai-use-consent disengagement-letter",
  "promissory-note iou payment-plan demand-for-payment debt-validation-letter",
  "copyright-assignment work-for-hire-agreement copyright-license dmca-takedown copyright-cease-and-desist",
  "character-letter relationship-affidavit hardship-letter invitation-letter translation-certificate",
  "wedding-photography catering-contract tattoo-consent house-cleaning tutoring-agreement vehicle-bill-of-sale",
  "puppy-sale pet-adoption pet-sitting horse-boarding beehive-placement",
  "deposit-demand repair-request resignation-letter medical-records-request cancel-membership",
  "conflict-of-interest-policy gift-agreement grant-agreement event-sponsorship volunteer-agreement",
];

/** Each Monday's eight. */
const MONDAYS: readonly (readonly [monday: string, slugs: string])[] = [
  ["2027-01-04", "one-way-nda debt-lawsuit-answer lead-paint-disclosure technology-assignment ugc-license wedding-planner job-application rental-application"],
  ["2027-01-11", "employee-confidentiality-agreement family-loan-agreement service-level-agreement dog-boarding-agreement non-circumvention-agreement notice-of-removal living-trust employee-handbook"],
  ["2027-01-18", "incorporator-action social-media-management dj-contract hoa-dispute-letter memorandum-of-understanding trademark-assignment non-compete-agreement contingency-fee-agreement"],
  ["2027-01-25", "commission-plan codicil expert-opinion-letter month-to-month-lease security-agreement corporate-bylaws nonprofit-bylaws small-claims-statement"],
  ["2027-02-01", "software-license master-services-agreement dog-training-agreement noise-complaint-letter whistleblower-policy pro-hac-vice-motion rent-increase-notice home-purchase-agreement"],
  ["2027-02-08", "initial-board-consent joint-representation-consent podcast-co-host-agreement hair-makeup-contract internship-agreement jury-demand refund-policy business-associate-agreement"],
  ["2027-02-15", "change-order lease-guaranty pet-custody-agreement pilot-agreement partnership-agreement location-release layoff-notice lease-termination-agreement"],
  ["2027-02-22", "litigation-hold retainer-agreement third-party-payer-letter accommodation-request lease-renewal background-check-disclosure cease-desist-letter nonprofit-articles"],
  ["2027-03-01", "film-crew-agreement document-requests debt-settlement-agreement invention-disclosure event-vendor-agreement beta-test-agreement handyman-agreement rent-receipt"],
  ["2027-03-08", "retainer-replenishment-letter side-letter affiliate-agreement requests-for-admission horse-lease split-sheet set-aside-default data-breach-notice"],
  ["2027-03-15", "revoke-power-of-attorney employment-verification-letter lease-violation-notice child-support-modification-letter sales-representative-agreement paid-in-full-letter affidavit-of-heirship insurance-claim-dispute"],
  ["2027-03-22", "deposition-notice beat-license massage-intake settlement-authority-letter acceptable-use-policy joint-venture-agreement security-deposit-statement privilege-log"],
  ["2027-03-29", "reference-release stock-warrant riding-lesson-release insurance-appeal fiscal-sponsorship co-marketing-agreement recording-agreement yoga-class-waiver"],
  ["2027-04-05", "stop-contact-letter landlord-entry-notice protective-order co-counsel-agreement diligence-request-list indemnity-agreement franchise-style-brand-license community-guidelines"],
  ["2027-04-12", "itemized-bill-request live-performance-agreement doula-agreement equipment-agreement commercial-sublease child-medical-consent discovery-letter purchase-agreement-goods"],
  ["2027-04-19", "advisor-agreement grazing-lease credit-dispute-letter client-status-letter medical-bill-dispute sync-license landscaping-contract estoppel-certificate"],
  ["2027-04-26", "subpoena-objections purchase-order stock-option-grant ai-use-policy data-processing-agreement executor-letter filing-cover-letter distribution-agreement"],
  ["2027-05-03", "motion-to-dismiss storage-space-rental artist-management snow-removal lemon-law-letter expert-witness-agreement billing-error-letter farm-share"],
  ["2027-05-10", "option-exercise-notice manufacturing-agreement motion-for-extension parking-space-rental temporary-guardianship anti-harassment-policy art-commission-agreement daycare-agreement"],
  ["2027-05-17", "arbitration-opt-out ai-training-data-license equipment-rental dmca-counter-notice rsu-agreement card-authorization motion-to-compel short-term-rental"],
  ["2027-05-24", "identity-theft-letter gallery-consignment music-lessons-agreement consignment-agreement farmland-lease contractor-demand facility-use-agreement phantom-stock-plan"],
  ["2027-05-31", "social-media-policy motion-for-summary-judgment purchase-counteroffer asset-purchase-agreement ai-voice-consent letter-of-protection website-design-agreement coaching-agreement"],
  ["2027-06-07", "motion-in-limine board-consent irs-penalty-letter gift-letter stock-purchase-agreement co-ownership-agreement grandparent-caregiver-agreement expense-policy"],
  ["2027-06-14", "inheritance-disclaimer immigration-records-request ghostwriting-agreement auto-repair-authorization hay-sale proposed-order membership-interest-purchase board-minutes"],
  ["2027-06-21", "closing-letter parking-ticket-appeal lease-option information-security-policy non-compete-sale-of-business mural-agreement motion-to-withdraw lender-hardship-letter"],
  ["2027-06-28", "trademark-cease-and-desist car-rental-private stockholder-consent written-warning easement-agreement jury-duty-letter of-counsel-agreement contract-amendment"],
  ["2027-07-05", "declaration maple-tapping co-author-agreement boat-charter director-indemnification contributor-agreement fence-agreement babysitting-agreement"],
  ["2027-07-12", "assignment-of-contract bank-fraud-dispute authorization-letter tolling-agreement performance-improvement-plan option-agreement drone-services contract-lawyer-agreement"],
  ["2027-07-19", "shareholders-agreement notice-of-breach subcontractor-agreement offer-of-judgment fishing-access residency-letter youth-sports-consent termination-letter"],
  ["2027-07-26", "vulnerability-disclosure-policy nil-agreement vending-machine-placement buy-sell-agreement stop-payments-letter lien-waiver termination-notice beneficiary-receipt"],
  ["2027-08-02", "personal-declaration stipulation-of-dismissal succession-plan settlement-agreement trademark-coexistence character-reference-court esports-player-agreement food-truck-event"],
  ["2027-08-09", "stock-transfer construction-change-order name-change-petition arbitration-agreement mutual-release firewood-timber-sale hackathon-rules goodwill-letter"],
  ["2027-08-16", "caregiver-agreement firm-ai-policy end-lawyer-letter contest-rules owner-operator-lease company-dissolution property-management-agreement mediation-agreement"],
  ["2027-08-23", "partnership-dissolution book-publishing-agreement booth-rental assistance-animal-request cohost-agreement known-donor-agreement limited-scope-agreement common-interest-agreement"],
  ["2027-08-30", "motion-to-seal pet-addendum notice-of-appeal conflict-waiver postnuptial-agreement file-retention-policy trademark-license letter-of-representation"],
  ["2027-09-06", "patent-license aesthetic-consent corporate-disclosure-statement counseling-consent pool-service podcast-guest-release vehicle-payment-agreement dog-walking"],
  ["2027-09-13", "venue-rental dog-grooming-release horse-sale move-in-checklist livestock-sale hunting-lease statement-of-work military-lease-termination"],
  ["2027-09-20", "personnel-file-request wage-demand workplace-complaint work-injury-notice personal-guaranty claim-notice-letter injury-demand-letter event-services-contract"],
  ["2027-09-27", "refund-demand timeshare-cancellation stud-service robocall-letter foia-request convertible-note public-records-request property-tax-appeal"],
  ["2027-10-04", "referral-agreement special-education-request board-member-agreement late-rent-notice donor-receipt child-protection-policy family-leave-request activity-waiver"],
  ["2027-10-11", "personal-training adverse-action-notices unemployment-appeal investor-rights-agreement"],
];

/** Not until someone has looked this up: `"small-claims-statement": "California’s $12,500 limit."`. Empty since 2026-12-24. */
export const WAITING: Readonly<Record<string, string>> = {};

/** Each template's day, by its address. One that's still waiting has none. */
export const RELEASES: ReadonlyMap<string, string> = new Map([
  ...OPENING.flatMap((line) => line.split(" ").map((slug) => [slug, OPENING_DAY] as const)),
  ...MONDAYS.flatMap(([monday, line]) => line.split(" ").map((slug) => [slug, monday] as const)),
]);
