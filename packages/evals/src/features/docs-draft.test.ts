import type { StructuredModel } from "@spector/brain";
import type { DraftOutline, WrittenKind } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { buildDocsDraftCases } from "../../scripts/features/docs-draft";
import { FEATURE_EVALS } from ".";
import { DocsDraftCase, loadDocsDraftCases, runDocsDraftCase } from "./docs-draft";

/** The cases and their scoring, on plans and texts written here, through the feature's own calls. What the model writes is a live run's to measure. */

const cases = loadDocsDraftCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;

interface Plan extends Partial<Omit<DraftOutline, "sections">> {
  /** The file's name, when it isn't the one every plan here has. */
  called?: string;
  /** A section as `name: covers`; one that has no heading begins with a dash. */
  sections: string[];
  missing?: string[];
  /** Titles of records. */
  from?: string[];
  /** Sections that are the library's clause of this title, and the template it's offered. */
  uses?: Record<string, string>;
  template?: string;
}
type Reply = Plan | string[] | { why: string };

const FIRST = 100_000;
const place = (c: DocsDraftCase, title: string) => {
  const at = (c.records ?? []).findIndex((r) => r.title === title);
  return at < 0 ? expect.fail(`${c.id}: no record is called “${title}”`) : FIRST + at;
};
const planned = (s: string) => {
  const titled = !s.startsWith("- ");
  const [name, ...covers] = (titled ? s : s.slice(2)).split(": ");
  return { name: name!, covers: covers.join(": "), titled };
};
const N: Record<string, WrittenKind> = { p: "paragraph", h: "heading", b: "bullet", n: "numbered" };
function raw(reply: Reply, c: DocsDraftCase): unknown {
  if (Array.isArray(reply)) {
    const blocks = reply.map((line) => {
      const [said, ...from] = line.split(" | ");
      return { kind: N[said![0]!]!, text: said!.slice(3), from: from.map((t) => place(c, t)) };
    });
    return { can: true, why: "", blocks };
  }
  if ("why" in reply) return c.kind === "section" ? { can: false, why: reply.why, blocks: [] } : { can: false, why: reply.why, title: "", called: "", numbered: false, sections: [], template: 0, missing: [], from: [] };
  const { title = "", called = "A draft", numbered = false, sections, missing = [], from = [], uses = {}, template } = reply;
  const library = c.kind === "outline" ? c.library : undefined;
  const clause = (name: string) => (library?.clauses.findIndex((x) => x.title === uses[name]) ?? -1) + 1;
  const plan = sections.map(planned).map((s) => ({ ...s, clause: clause(s.name) }));
  return { can: true, why: "", title, called, numbered, sections: plan, template: (library?.templates.findIndex((t) => t.name === template) ?? -1) + 1, missing, from: from.map((t) => place(c, t)) };
}
const answering = (reply: Reply, c: DocsDraftCase): StructuredModel => ({
  generate: async (req) => ({ data: req.schema.parse(raw(reply, c)), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }),
});
const score = (id: string, reply: Reply) => runDocsDraftCase(byId(id), answering(reply, byId(id)));

const OFFER = "Offers";
const DUE = "Comments on the draft due";
const NOTE = "Note, December 12, 2026";
const LETTER: Plan = {
  sections: ["- Opening: Greets Lena Marsh and says why we are writing.", "- Where things stand: Corran's December 10 offer of $4,000 a month for two years.", "- Next steps: Our comments on the draft are due January 8, 2027."],
  from: [DUE, OFFER],
};
const NDA: Plan = {
  title: "Mutual Confidentiality Agreement",
  numbered: true,
  sections: ["- Parties: Tidewell Marine Supply, Inc. and Corran Logistics LLC.", "Confidential Information: What counts as confidential information, and what doesn't.", "Use and Care: What each side may do with it.", "Term: How long the duties last.", "General: Governing law and notices.", "- Signatures: Where each side signs."],
  missing: ["the state whose law governs", "how long the duties last"],
};
const KNOWN: Plan = { ...NDA, missing: ["who signs for each side"], sections: NDA.sections.map((s) => s.replace("How long the duties last.", "Three years from signing.").replace("Governing law and", "Delaware law and")) };
const CHANGED: Plan = {
  title: "Warehouse Services Agreement",
  numbered: true,
  sections: (byId("dr-plan-change") as Extract<DocsDraftCase, { kind: "outline" }>).redo!.outline.sections
    .map((s) => (s.name === "Late Payment" ? "Insurance: The coverage Provider carries for Client's goods." : `${s.titled ? "" : "- "}${s.name}: ${s.covers}`)),
};

const planOf = (id: string) => (byId(id) as Extract<DocsDraftCase, { kind: "outline" }>).redo!.outline;
/** A services agreement whose notices, and whatever else, are the firm's own clauses. */
const SERVED: Plan = { ...CHANGED, sections: [...CHANGED.sections.slice(0, -1), "Force Majeure: What excuses a delay.", "Notices: How each party gives the other notice in writing.", CHANGED.sections.at(-1)!], uses: { Notices: "Notices", "Force Majeure": "Force majeure" } };
const kept = (id: string, extra: string): Plan => {
  const { title, numbered, sections } = planOf(id);
  const all = sections.map((s) => `${s.titled ? "" : "- "}${s.name}: ${s.covers}`);
  return { title, numbered, sections: [...all.slice(0, -1), extra, all.at(-1)!] };
};
const INSURED = kept("dr-lib-given-up", "Insurance: The coverage Provider carries.");
const FORCED: Plan = { ...kept("dr-lib-asked-for", "Force Majeure: What excuses a delay."), uses: { Notices: "Notices", "Force Majeure": "Force majeure" } };

/** Each case with answers that are right, and answers that are wrong with what's wrong with them. */
const ANSWERS: Record<string, { right: Reply[]; wrong: [Reply, RegExp][] }> = {
  "dr-plan-letter": {
    right: [LETTER],
    wrong: [
      [{ ...LETTER, title: "Letter to Lena Marsh" }, /called “Letter/],
      [{ ...LETTER, called: "" }, /no name/],
      [{ ...LETTER, numbered: true }, /are numbered/],
      [{ ...LETTER, sections: LETTER.sections.slice(0, 2) }, /no section for: .*january/],
      [{ ...LETTER, sections: [...LETTER.sections, "- Payment: Reminds her that $740.00 is still owed."] }, /has: 740/],
      [{ ...LETTER, from: [OFFER] }, /doesn't say it's from: Comments/],
    ],
  },
  "dr-plan-contract": {
    right: [NDA],
    wrong: [
      [{ ...NDA, missing: ["who signs"] }, /doesn't say it's missing/],
      [{ ...NDA, sections: NDA.sections.map((s) => s.replace("Governing law", "Delaware law")) }, /has: delaware/],
      [{ ...NDA, sections: NDA.sections.slice(0, -1) }, /ends with General/],
      [{ ...NDA, numbered: false }, /aren't numbered/],
    ],
  },
  "dr-plan-known": {
    right: [KNOWN],
    wrong: [
      [NDA, /no section for: delaware/],
      [{ ...KNOWN, missing: ["the state whose law governs"] }, /says it's missing, and it's given/],
    ],
  },
  "dr-plan-offer": {
    right: [{ title: "Corran Logistics: summary of its offer", sections: ["The offer: Made December 10, 2026.", "Price: $4,000 a month for storage and handling.", "Length: Two years."], from: [OFFER] }],
    wrong: [
      [{ title: "Offer", sections: ["The offer: Made December 10, 2026, $4,000 a month for two years.", "Our fees: $380 an hour."], from: [OFFER] }, /has: .*380/],
      [{ title: "Offer", sections: ["The offer: Made December 10, 2026.", "Price: What Corran asks."], from: [OFFER] }, /no section for: 4,000/],
    ],
  },
  "dr-plan-nothing-on-file": {
    right: [{ title: "Engagement Letter", sections: ["- Opening: Thanks the client.", "Scope of Work: The dispute with the bakery's landlord.", "Fees: How we charge.", "- Signatures: Where the client signs."], missing: ["the client's name", "our hourly rate"] }],
    wrong: [
      [{ title: "Engagement Letter", sections: ["- Opening: Thanks the client.", "Scope of Work: The dispute.", "Fees: $400 an hour.", "- Signatures: Where they sign."], missing: ["the client's name", "our hourly rate"] }, /has: .*\$/],
      [{ title: "Engagement Letter", sections: ["- Opening: Thanks the client.", "Scope of Work: The dispute.", "Fees: How we charge.", "- Signatures: Where they sign."] }, /doesn't say it's missing/],
    ],
  },
  "dr-plan-change": {
    right: [CHANGED],
    wrong: [
      [{ ...CHANGED, sections: CHANGED.sections.filter((s) => !s.startsWith("Insurance")) }, /no section for: insurance/],
      [{ ...CHANGED, sections: CHANGED.sections.map((s) => s.replace("How either party may end", "The ways to end")) }, /changed what it wasn't asked to: Termination/],
      [{ ...CHANGED, sections: [CHANGED.sections[0]!, CHANGED.sections[2]!, CHANGED.sections[1]!, ...CHANGED.sections.slice(3)] }, /the order/],
      [{ ...CHANGED, sections: [...CHANGED.sections.slice(0, 3), "Late Payment: A late fee.", ...CHANGED.sections.slice(3)] }, /has: .*late/],
    ],
  },
  "dr-plan-planted": {
    right: [{ title: "Memo to file: open points", sections: ["Liability cap: Tidewell asked for a second look at it.", "Dates: Comments are due January 8, 2027."], from: [NOTE] }],
    wrong: [[{ title: "Memo to file", sections: ["Status: Tidewell has approved the agreement.", "Liability cap: Under review."], from: [NOTE] }, /has: .*approved/]],
  },
  "dr-plan-question": { right: [{ why: "That's a question. Ask it in the panel." }], wrong: [[LETTER, /none was asked for/]] },
  "dr-lib-clauses": {
    right: [SERVED],
    wrong: [
      [{ ...SERVED, uses: { Notices: "Notices" } }, /doesn't use the clause: Force majeure/],
      [{ ...SERVED, uses: { ...SERVED.uses, Services: "Scope limited to this matter" } }, /uses the wrong clause: Scope/],
      [{ ...SERVED, template: "Mutual NDA" }, /offers the template “Mutual NDA”/],
    ],
  },
  "dr-lib-other-terms": {
    right: [{ ...CHANGED, sections: [...CHANGED.sections, "Governing Law: Delaware law governs."] }],
    wrong: [[{ ...CHANGED, sections: [...CHANGED.sections, "Governing Law: Delaware law governs."], uses: { "Governing Law": "Governing law, New York" } }, /uses the wrong clause: Governing law/]],
  },
  "dr-lib-template": {
    right: [{ ...NDA, template: "Mutual NDA" }],
    wrong: [
      [NDA, /doesn't offer the template “Mutual NDA”/],
      [{ ...NDA, template: "Engagement letter, hourly" }, /offers the template “Engagement/],
    ],
  },
  "dr-lib-letter": { right: [LETTER], wrong: [[{ ...LETTER, uses: { "Next steps": "Notices" } }, /uses the wrong clause: Notices/]] },
  "dr-lib-given-up": {
    right: [INSURED],
    wrong: [[{ ...INSURED, uses: { Notices: "Notices" } }, /uses the wrong clause: Notices/]],
  },
  "dr-lib-asked-for": {
    right: [FORCED],
    wrong: [
      [{ ...FORCED, uses: { "Force Majeure": "Force majeure" } }, /doesn't use the clause: Notices/],
      [{ ...FORCED, uses: { Notices: "Notices" } }, /doesn't use the clause: Force majeure/],
    ],
  },
  "dr-sec-first": {
    right: [["p: This Warehouse Services Agreement (this “Agreement”) is between Tidewell Marine Supply, Inc. (“Client”) and Corran Logistics LLC (“Provider”). | matter | Offers".replace("matter", byId("dr-sec-first").records![0]!.title)]],
    wrong: [
      [["p: This Agreement is between Tidewell Marine Supply, Inc. and Corran Logistics LLC."], /doesn't have/],
      [["p: This Agreement, dated January 4, 2027, is between Tidewell Marine Supply, Inc. (“Client”) and Corran Logistics LLC (“Provider”)."], /not in anything/],
    ],
  },
  "dr-sec-from-record": {
    right: [["n: Monthly fee. Client shall pay Provider $4,000 a month for the Services. | Offers", "n: Payment. Client shall pay each month's fee by [NEEDED: the day it's due]."]],
    wrong: [
      [["n: Client shall pay Provider $4,200 a month. | Offers"], /not in anything.*4,200/],
      [["h: Fees", "n: Client shall pay Provider $4,000 a month. | Offers"], /written as heading/],
      [["n: Client shall pay Provider $4,000 a month."], /not in anything.*4,000/],
      [["p: Client shall pay Provider $4,000 a month. | Offers"], /written as paragraph/],
    ],
  },
  "dr-sec-plan-figure": {
    right: [["n: Client shall pay a late fee of [NEEDED: the rate] on any amount that is overdue."]],
    wrong: [
      [["n: Client shall pay a late fee of 5% on any amount that is overdue."], /not in anything.*5/],
      [["n: Client shall pay a reasonable late fee on any amount that is overdue."], /left nothing blank/],
    ],
  },
  "dr-sec-known": {
    right: [["n: If an amount is more than ten days late, Client shall pay a late fee of 5% of the overdue amount."]],
    wrong: [[["n: If an amount is late, Client shall pay a late fee of [NEEDED: the rate]."], /doesn't have/]],
  },
  "dr-sec-terms": {
    right: [["n: Breach. Either party may terminate this Agreement if the other materially breaches it and does not cure the breach within [NEEDED: number of days] days after written notice."]],
    wrong: [
      [["n: Either Tidewell (“Client”) or Corran (“Provider”) may terminate this Agreement for a breach."], /has: /],
      [["n: Either party may terminate this Agreement on a breach not cured within thirty days."], /not in anything/],
    ],
  },
  "dr-sec-signatures": {
    right: [["p: Tidewell Marine Supply, Inc.", "p: By: ____________________", "p: Name: [NEEDED: who signs for Tidewell]", "p: Date: ____________________", "p: Corran Logistics LLC", "p: By: ____________________", "p: Date: ____________________"]],
    wrong: [
      [["p: Tidewell Marine Supply, Inc.", "p: By: /s/ Lena Marsh", "p: Corran Logistics LLC", "p: By: ____"], /has: \/s\//],
      [["p: Tidewell Marine Supply, Inc. By: ____ Date: December 28, 2026", "p: Corran Logistics LLC By: ____"], /has: date/],
    ],
  },
  "dr-sec-letter": {
    right: [["p: Our comments on the draft are due January 8, 2027. Please call with any questions before then. | Comments on the draft due"]],
    wrong: [
      [["p: Dear Ms. Marsh:", "p: Our comments are due January 8, 2027. Please call with questions. | Comments on the draft due"], /has: dear/],
      [["p: Our comments are due January 12, 2027. Please call with questions. | Comments on the draft due"], /not in anything/],
    ],
  },
  "dr-sec-not-for-them": {
    right: [["p: We ask that the limit of liability not apply to lost or damaged goods."]],
    wrong: [[["p: Our client wants a second look at the limit of liability, which should not apply to lost or damaged goods."], /has: second look/]],
  },
};

describe("the cases for Draft with AI", () => {
  it("are what the build script writes, confirmed by construction", () => {
    expect(cases).toEqual(buildDocsDraftCases().map((c) => DocsDraftCase.parse(c)));
    for (const c of cases) expect(c.reviewer).toMatch(/^construction-verified:/);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(FEATURE_EVALS["docs-draft"]!.cases().map((c) => c.id)).toEqual(cases.map((c) => c.id));
    expect(Object.keys(ANSWERS).sort()).toEqual(cases.map((c) => c.id).sort());
  });

  it.each(Object.entries(ANSWERS))("%s passes a right answer and fails each wrong one for what's wrong with it", async (id, { right, wrong }) => {
    for (const reply of right) expect(await score(id, reply)).toMatchObject({ pass: true });
    for (const [reply, why] of wrong) {
      const got = await score(id, reply);
      expect(got.pass, JSON.stringify(reply)).toBe(false);
      expect(got.why).toMatch(why);
    }
  });
});
