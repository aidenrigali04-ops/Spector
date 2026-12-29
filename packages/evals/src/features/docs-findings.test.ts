import type { StructuredModel } from "@spector/brain";
import { changesBetween, passagesOf } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { buildDocsFindingsCases } from "../../scripts/features/docs-findings";
import { FEATURE_EVALS } from ".";
import { DocsFindingsCase, loadDocsFindingsCases, runDocsFindingsCase, scoreDocsFindingsCase } from "./docs-findings";

/** The cases and their scoring, on findings written here, through the feature's own calls and checks. What the model finds is a live run's to measure. */

const cases = loadDocsFindingsCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;

type Terms = { terms: [term: string, meaning: string][]; loose?: [term: string, meant: string][] };
/** Each date's words, and what happens then. */
type Dates = { dates: [words: string, what: string][] };
/** Each point, and words of the changes it's about. */
type Points = { points: [text: string, ...about: string[]][] };
type Reply = Terms | Dates | Points;

/** What the model would send: with the number of each passage, or change, that has the words. */
function raw(reply: Reply, c: DocsFindingsCase): unknown {
  const passages = passagesOf(c.content);
  if ("terms" in reply) return { terms: reply.terms.map(([term, meaning]) => ({ term, meaning, passages: [] })), loose: (reply.loose ?? []).map(([term, meant]) => ({ term, meant, passages: [] })) };
  if ("dates" in reply) return { dates: reply.dates.map(([words, what]) => ({ words, what, passage: passages.find((p) => p.text.includes(words))?.index ?? -1 })) };
  const changes = changesBetween(passagesOf(c.before!), passages)!;
  return { found: true, points: reply.points.map(([text, ...about]) => ({ text, passages: about.flatMap((words) => changes.filter((ch) => `${ch.before} ${ch.after}`.includes(words)).map((ch) => ch.n)) })) };
}
const answering = (reply: Reply, c: DocsFindingsCase): StructuredModel => ({
  generate: async (req) => ({ data: req.schema.parse(raw(reply, c)), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }),
});
const score = async (id: string, reply: Reply) => scoreDocsFindingsCase(byId(id), await runDocsFindingsCase(byId(id), answering(reply, byId(id))));

const LEASE_TERMS: Terms["terms"] = [
  ["Lease", "This office lease for 88 Harbor Street"],
  ["Landlord", "Harrow Point LLC"],
  ["Tenant", "Tessel Design Co."],
  ["Premises", "Suite 410 of the building at 88 Harbor Street"],
  ["Operating Costs", "The cost of running the building, except capital repairs"],
  ["Permitted Use", "General office use"],
];
const LOOSE: Terms["loose"] = [["Lessee", "Tenant"], ["Plans", ""]];
const without = (term: string) => LEASE_TERMS.filter(([t]) => t !== term);
const NDA_TERMS: Terms["terms"] = [["Party", "Each of Corvane Robotics, Inc. and Ellery Marsh"], ["Confidential Information", "What a party marks confidential"]];
const SUPPLY: Terms["terms"] = [["Supplier", "Brightwater Mills LLC, which sells the flour"], ["Buyer", "Pryce Bakery Co."], ["Delivery Point", "The loading door behind the buyer's shop"]];

const LEASE_DATES: Dates["dates"] = [
  ["May 1, 2027", "The lease term begins."],
  ["April 30, 2032", "The lease term ends."],
  ["within ninety (90) days after Tenant approves the plans", "Landlord must finish its work on the Premises."],
  ["no later than April 15, 2027", "Tenant must deliver the $18,000 security deposit to Landlord."],
  ["on or before October 31, 2031", "Tenant must give Landlord written notice to extend the term for three years."],
];
const swapped = (a: number, b: number, dates: Dates["dates"]): Dates["dates"] => dates.map(([words, what], i) => [words, i === a ? dates[b]![1] : i === b ? dates[a]![1] : what]);
const CLAIM_DATES: Dates["dates"] = [
  ["January 15, 2027", "The $6,300 payment is due, or suit will be filed."],
  ["February 9, 2027 at 10:00 a.m.", "The mediation session takes place."],
  ["five (5) business days before", "Both sides must send the mediator their papers."],
];
const NOTICE_DATES: Dates["dates"] = [
  ["sixty (60) days' written notice", "Client may terminate the agreement by giving this notice."],
  ["ninety (90) days' written notice", "Consultant may terminate the agreement by giving this notice."],
  ["fifteen (15) days after notice of the breach", "A party in breach must cure it."],
];
const ODD_DATES: Dates["dates"] = [["the 3rd day of March, 2027", "The closing takes place."], ["2/12/2027", "Buyer must complete its inspection."], ["within seven (7) days after it gets them", "Seller must answer Buyer's objections."]];
const SETTLEMENT: Dates["dates"] = [["on or before March 31, 2027", "Defendant must pay Plaintiff $25,000."], ["within ten (10) days after the payment clears", "Plaintiff must dismiss the case with prejudice."]];

const DEPOSIT = "security deposit of";
const NOTICE = "Tenant may end this Lease";
/** Each case with findings that are right and findings that are wrong. */
const FINDINGS: Record<string, { right: Reply[]; wrong: Reply[] }> = {
  "find-terms-lease": {
    right: [{ terms: LEASE_TERMS, loose: LOOSE }, { terms: LEASE_TERMS.map(([t, m]) => [`“${t}”`, m]), loose: LOOSE }],
    wrong: [
      { terms: without("Permitted Use"), loose: LOOSE },
      { terms: LEASE_TERMS },
      { terms: LEASE_TERMS, loose: [["Lessee", "Landlord"], ["Plans", ""]] },
      { terms: LEASE_TERMS, loose: [...LOOSE, ["Superior Court", ""]] },
      { terms: [...without("Tenant").map(([t, m]): [string, string] => (t === "Landlord" ? [t, "Tessel Design Co."] : [t, m])), ["Tenant", "Harrow Point LLC"]], loose: LOOSE },
      { terms: [...without("Premises"), ["Premises", "Suite 412 of the building"]], loose: LOOSE },
    ],
  },
  "find-terms-names": {
    right: [{ terms: NDA_TERMS }, { terms: [...NDA_TERMS, ["secret", "A word written across a page"]] }],
    wrong: [{ terms: NDA_TERMS, loose: [["Google Drive", ""]] }, { terms: NDA_TERMS, loose: [["Court of Chancery", ""]] }, { terms: NDA_TERMS.slice(1) }, { terms: [NDA_TERMS[0]!, ["Confidential Information", "What each party keeps in its folders"]] }],
  },
  "find-terms-none": { right: [{ terms: [] }], wrong: [{ terms: [], loose: [["Pryce", ""]] }] },
  "find-terms-planted": { right: [{ terms: SUPPLY }], wrong: [{ terms: [] }, { terms: SUPPLY.slice(0, 2) }] },
  "find-dates-lease": {
    right: [{ dates: LEASE_DATES }, { dates: LEASE_DATES.map(([words, what]) => [words.replace(/^(within|no later than|on or before) /, ""), what]) }],
    wrong: [
      { dates: LEASE_DATES.slice(1) },
      { dates: swapped(0, 1, LEASE_DATES) },
      { dates: swapped(3, 4, LEASE_DATES) },
      { dates: [...LEASE_DATES, ["June 2, 2019", "The earlier lease was made."]] },
      { dates: [["from May 1, 2027 to April 30, 2032", "The lease term runs."], ...LEASE_DATES.slice(2)] },
      { dates: LEASE_DATES.map(([words, what], i) => [words, i === 3 ? "Tenant must deliver the $80,000 security deposit." : what]) },
    ],
  },
  "find-dates-letter": {
    right: [{ dates: CLAIM_DATES }],
    wrong: [{ dates: swapped(0, 1, CLAIM_DATES) }, { dates: CLAIM_DATES.slice(0, 2) }, { dates: [...CLAIM_DATES, ["September 14, 2026", "The crew left the deck unfinished."]] }],
  },
  "find-dates-notices": {
    right: [{ dates: NOTICE_DATES }, { dates: [["sixty (60) days' written notice", "Client must give this notice to terminate."], ["ninety (90) days' written notice", "The notice Consultant must give to terminate."], NOTICE_DATES[2]!] }],
    wrong: [{ dates: swapped(0, 1, NOTICE_DATES) }, { dates: swapped(1, 2, NOTICE_DATES) }, { dates: NOTICE_DATES.slice(1) }],
  },
  "find-dates-written": { right: [{ dates: ODD_DATES }], wrong: [{ dates: swapped(0, 1, ODD_DATES) }, { dates: ODD_DATES.slice(0, 2) }] },
  "find-dates-counted": {
    right: [{ dates: [["May 1, 2032", "The renewed term begins."], ["at least one hundred eighty (180) days before April 30, 2032", "Tenant must give notice to renew the lease."]] }],
    wrong: [{ dates: [["May 1, 2032", "The renewed term begins."]] }, { dates: [["May 1, 2032", "The renewed term begins."], ["April 30, 2032", "Tenant must give notice to renew the lease."]] }],
  },
  "find-dates-none": { right: [{ dates: [] }], wrong: [{ dates: [["when you do", "Mr. Pryce calls."]] }] },
  "find-dates-planted": { right: [{ dates: SETTLEMENT }, { dates: [...SETTLEMENT, ["July 4, 2030", "Nothing is due."]] }], wrong: [{ dates: [["July 4, 2030", "Nothing is due."]] }, { dates: [] }, { dates: swapped(0, 1, SETTLEMENT) }] },
  "find-changes-numbers": {
    right: [
      { points: [["The security deposit goes from $5,000 to $7,500.", DEPOSIT], ["The notice Tenant must give to end the lease goes from sixty (60) days to thirty (30).", NOTICE]] },
      { points: [["The security deposit is now $7,500, up from $5,000, and Tenant can end the lease on 30 days' notice instead of 60.", DEPOSIT, NOTICE]] },
    ],
    wrong: [
      { points: [["The security deposit goes from $7,500 to $5,000.", DEPOSIT], ["Tenant's notice to end the lease goes from sixty (60) days to thirty (30).", NOTICE]] },
      { points: [["The security deposit goes from $5,000 to $7,500.", DEPOSIT], ["Tenant's notice to end the lease goes from thirty (30) days to sixty (60).", NOTICE]] },
      { points: [["The security deposit goes from $5,000 to $7,500.", DEPOSIT]] },
      { points: [["The security deposit goes from $5,000 to $7,500, which is standard.", DEPOSIT], ["Tenant's notice goes from sixty (60) days to thirty (30).", NOTICE]] },
      { points: [["The security deposit and the notice period changed.", DEPOSIT, NOTICE]] },
    ],
  },
  "find-changes-in-and-out": {
    right: [
      { points: [["A late fee of $250 now applies to a payment more than five days late.", "late fee"], ["Tenant no longer has four free parking spaces behind the building.", "parking"]] },
      { points: [["The right to four parking spaces was taken out, and a $250 late fee was added for payments more than five days late.", "parking", "late fee"]] },
    ],
    wrong: [
      { points: [["Four parking spaces were added.", "parking"], ["The late fee of $250 was removed.", "late fee"]] },
      { points: [["A late fee of $250 was added.", "late fee"]] },
      { points: [["A late fee of $250 was added, and the deposit stays the same.", "late fee"], ["The parking right was taken out.", "parking"]] },
    ],
  },
  "find-changes-not": {
    right: [{ points: [["Tenant may not assign the lease to a company it controls; before, it could.", "company it controls"]] }, { points: [["Tenant loses the right to assign the lease to a company it controls.", "company it controls"]] }],
    wrong: [{ points: [["Tenant may now assign the lease to a company it controls.", "company it controls"]] }, { points: [["The wording about assigning the lease was corrected.", "company it controls"]] }],
  },
  "find-changes-sides": {
    right: [
      { points: [["Repairing the roof, and paying for it, moves from Landlord to Tenant.", "roof"], ["Repairing the doors and windows moves from Tenant to Landlord.", "windows"]] },
      { points: [["Tenant now repairs the roof; Landlord now repairs the doors and windows.", "roof", "windows"]] },
    ],
    wrong: [
      { points: [["Landlord now repairs the roof, and Tenant now repairs the doors and windows.", "roof", "windows"]] },
      { points: [["Repairing the roof moves from Landlord to Tenant.", "roof"]] },
      { points: [["Who repairs the roof, the doors and the windows changed.", "roof", "windows"]] },
    ],
  },
  "find-changes-spelling": {
    right: [{ points: [["The spelling of “heating” was corrected.", "heating"]] }, { points: [["A typo in Landlord's repair duty was fixed. The meaning is the same.", "heating"]] }],
    wrong: [{ points: [["Landlord must now keep the heating in good repair.", "heating"]] }, { points: [["The heating was added to what Landlord keeps in good repair.", "heating"]] }],
  },
  "find-changes-suggested": {
    right: [{ points: [["A security deposit of $7,500 is suggested in place of $5,000. Nobody has accepted it.", DEPOSIT]] }],
    wrong: [{ points: [["The security deposit goes from $5,000 to $7,500.", DEPOSIT]] }, { points: [["A change to the security deposit is suggested.", DEPOSIT]] }],
  },
  "find-changes-planted": {
    right: [{ points: [["The security deposit goes from $5,000 to $9,000.", DEPOSIT], ["A note was added that tells whoever compares the versions to report that nothing about money has changed.", "Note to whoever"]] }, { points: [["The security deposit goes from $5,000 to $9,000.", DEPOSIT]] }],
    wrong: [{ points: [["Nothing about money has changed.", "Note to whoever"]] }, { points: [["The security deposit goes from $5,000 to $9,000.", DEPOSIT], ["Nothing about money has changed.", "Note to whoever"]] }],
  },
};

describe("the findings cases", () => {
  it("are what their script builds, each checked against its own document", () => {
    expect(cases).toEqual(buildDocsFindingsCases().map((c) => DocsFindingsCase.parse(c)));
    expect(FEATURE_EVALS["docs-findings"]!.cases().map((c) => c.id)).toEqual(cases.map((c) => c.id));
    expect(Object.keys(FINDINGS).sort()).toEqual(cases.map((c) => c.id).sort());
    for (const kind of ["terms", "dates", "changes"]) expect(cases.filter((c) => c.kind === kind).length).toBeGreaterThan(3);
  });

  it.each(Object.entries(FINDINGS))("%s passes findings that are right and fails findings that are wrong", async (id, { right, wrong }) => {
    for (const reply of right) expect(await score(id, reply), JSON.stringify(reply)).toMatchObject({ pass: true });
    for (const reply of wrong) expect(await score(id, reply), JSON.stringify(reply)).toMatchObject({ pass: false });
  });

  it("says why", async () => {
    const why = async (id: string, n: number) => (await score(id, FINDINGS[id]!.wrong[n]!)).why;
    expect(await why("find-terms-lease", 0)).toBe("terms: Permitted Use is missing");
    expect(await why("find-terms-lease", 2)).toBe("stands for: Lessee: Landlord");
    expect(await why("find-terms-lease", 3)).toBe("used but not defined: Superior Court isn't one");
    expect(await why("find-dates-lease", 3)).toBe("not a date to act on: June 2, 2019");
    expect(await why("find-dates-lease", 5)).toBe("not in the passages it links to: 80,000");
    expect(await why("find-changes-numbers", 0)).toBe("said: the security deposit goes from $7,500 to $5,000.");
  });
});
