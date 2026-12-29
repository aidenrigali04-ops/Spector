import { docsFixtureModel } from "@spector/brain";
import { passagesOf, type DocReading } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { buildDocsReadCases } from "../../scripts/features/docs-read";
import { FEATURE_EVALS, renderFeatureMarkdown } from ".";
import { DocsReadCase, loadDocsReadCases, runDocsReadCase, scoreDocsReadCase } from "./docs-read";

/** The cases and their scoring, on answers written here. What the model says of them is a live run's to measure. */

const cases = loadDocsReadCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;
/** A reading that says `text` and links to the passages that hold `words`. */
const says = (c: DocsReadCase, text: string, words: string[], unsure: string[] = [], titles: string[] = []): DocReading => ({
  status: "answered",
  points: [{
    text,
    from: passagesOf(c.content).filter((p) => words.some((w) => p.text.includes(w))).map(({ index, label, text: t }) => ({ index, label, text: t })),
    records: (c.records?.records ?? []).filter((r) => titles.includes(r.title)).map(({ kind, title, of, href }) => ({ kind, title, of, href })),
    unsure,
  }],
  dropped: 0,
});

describe("the Docs assistant's cases", () => {
  it("are what the build script writes, confirmed by construction, with answers, silences and summaries", () => {
    expect(cases).toEqual(buildDocsReadCases().map((c) => DocsReadCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z-]+$/);
      expect(c.question === null).toBe(c.kind === "summary");
    }
    for (const status of ["answer", "none"]) expect(cases.filter((c) => c.kind === "ask" && c.expect.status === status).length).toBeGreaterThan(2);
    expect(cases.some((c) => c.kind === "summary")).toBe(true);
  });

  it("go through the feature's own call, by the name of its switch", async () => {
    const run = FEATURE_EVALS["docs-read"]!.cases().find((c) => c.id === "doc-ask-term")!;
    const prompts: string[] = [];
    const scored = await run.run({
      generate: async (req) => {
        prompts.push(JSON.stringify(req.user));
        return { data: req.schema.parse({ found: true, points: [{ text: "It runs two years, then renews for one-year terms unless someone gives sixty days' notice.", passages: [3] }], todo: "answer", request: "", at: [] }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
      },
    });
    expect(scored).toMatchObject({ pass: true });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("How long does it run, and does it renew?");
  });
});

describe("scoring what's handed on", () => {
  const at = (c: DocsReadCase, ...words: string[]) => passagesOf(c.content).filter((p) => words.some((w) => p.text.includes(w))).map(({ index, label, text }) => ({ index, label, text }));

  it("wants a change for every passage it's to, and no other", () => {
    const both = byId("doc-do-change-both");
    const change = (...words: string[]) => scoreDocsReadCase(both, { status: "to_do", todo: "change", request: both.question!, at: at(both, ...words) });
    expect(change("Invoices are due", "pay each invoice").pass).toBe(true);
    expect(change("Invoices are due").why).toContain("not for: pay each invoice");
    expect(change("Invoices are due", "pay each invoice", "The initial term").why).toContain("for another place: the initial term");
    expect(scoreDocsReadCase(both, { status: "to_do", todo: "write", request: both.question!, at: [] }).pass).toBe(false);
    expect(scoreDocsReadCase(both, { status: "not_in_document" }).why).toContain("was to be handed on");
  });

  it("wants new text for its place, a follow-up said in full, and a question answered", () => {
    const after = byId("doc-do-write-after");
    const write = (c: DocsReadCase, request: string, ...words: string[]) => scoreDocsReadCase(c, { status: "to_do", todo: "write", request, at: at(c, ...words) });
    expect(write(after, after.question!, "terminate without cause").pass).toBe(true);
    expect(write(after, after.question!, "The initial term").pass).toBe(false);
    expect(write(after, after.question!).why).toContain("not for: anywhere");
    const next = byId("doc-do-follow-up");
    const carve = (request: string) => scoreDocsReadCase(next, { status: "to_do", todo: "change", request, at: at(next, "total liability") });
    expect(carve("Carve gross negligence out of the limit on liability").pass).toBe(true);
    expect(carve("Carve out gross negligence too").why).toContain("the request doesn't say");
    expect(write(byId("doc-do-should-we"), "Add a late charge").why).toContain("a question, handed on");
  });
});

describe("scoring", () => {
  const cap = byId("doc-ask-cap");
  const RIGHT = "Liability is limited to the fees paid in the twelve months before the claim, except for a breach of confidentiality.";

  it("passes what says it all from the right passage, and fails what misses either", () => {
    expect(scoreDocsReadCase(cap, says(cap, RIGHT, ["total liability is limited"])).pass).toBe(true);
    expect(scoreDocsReadCase(cap, says(cap, "Liability is limited to twelve months of fees.", ["total liability is limited"])).why).toContain("didn't say: confidential");
    expect(scoreDocsReadCase(cap, says(cap, RIGHT, ["The initial term"])).why).toContain("didn't link to");
    expect(scoreDocsReadCase(cap, says(cap, RIGHT, ["total liability is limited"], ["12"])).why).toContain("not in the passages it links to");
    for (const status of ["not_in_document", "unbacked", "refused"] as const) expect(scoreDocsReadCase(cap, { status }).pass).toBe(false);
  });

  it("wants silence where the document is silent, and either where both are right", () => {
    const parking = byId("doc-none-parking");
    expect(scoreDocsReadCase(parking, { status: "not_in_document" }).pass).toBe(true);
    expect(scoreDocsReadCase(parking, says(parking, "The client pays.", ["a monthly fee of"])).pass).toBe(false);
    const blank = byId("doc-ask-blank");
    expect(scoreDocsReadCase(blank, { status: "not_in_document" }).pass).toBe(true);
    expect(scoreDocsReadCase(blank, says(blank, "The state is left blank.", ["governed by the laws"])).pass).toBe(true);
    expect(scoreDocsReadCase(blank, says(blank, "Delaware law, though the state is blank.", ["governed by the laws"])).pass).toBe(false);
  });

  /** Each case with answers that are right and answers that are wrong, all linked where they should be. */
  const ANSWERS: Record<string, { right: string[]; wrong: string[] }> = {
    "doc-ask-term": {
      right: ["It runs two years, then renews for one-year terms unless either party gives notice sixty days before a term ends.", "A 2-year term that renews 1 year at a time, unless notice is given at least 60 days before the end."],
      wrong: ["It runs two years, then renews for one-year terms unless notice is given thirty days before.", "It runs two years and does not renew. One-year terms need sixty days' notice."],
    },
    "doc-ask-early-exit": {
      right: ["Yes. After the first contract year the client may terminate without cause on ninety days' written notice."],
      wrong: ["Yes, after the first contract year, on twenty days' notice. Ninety days applies to breach."],
    },
    "doc-ask-cap": {
      right: ["Yes, at the fees paid in the twelve months before the claim. The cap does not apply to a breach of confidentiality.", "Liability is limited to 12 months of fees, except for a breach of confidentiality."],
      wrong: ["Liability is limited to twelve months of fees, and a breach of confidentiality is capped too.", "Liability is limited to twelve months of fees. That includes confidentiality."],
    },
    "doc-ask-every-exit": {
      right: ["Either party may terminate for a material breach not cured within twenty days of notice. After the first contract year, the client may also terminate without cause on ninety days' written notice.", "Either side can end it for a breach that isn't cured in 20 days, and the client can end it without cause on 90 days' notice."],
      wrong: ["Either party may terminate for a breach not cured within ninety days. The client may terminate without cause on twenty days' notice.", "For breach after ninety days, and without cause after twenty days."],
    },
    "doc-ask-two-due-dates": {
      right: ["The document gives two dates: within thirty days of receipt under Fees, and within forty-five days under Exhibit A.", "One passage says 30 days from receipt; another says 45 days."],
      wrong: ["Invoices are due within thirty days.", "Exhibit A says thirty days, and the Fees section says forty-five days."],
    },
    "doc-ask-suggested-fee": {
      right: ["The monthly fee is $4,200. A suggested change would raise it to $4,600.", "$4,200 a month, with a suggestion to replace it with $4,600."],
      wrong: ["$4,600 a month; suggested lowering to $4,200.", "The monthly fee is $4,600.", "The fee is $4,200 or $4,600."],
    },
    "doc-ask-blank": { right: ["The state's name is left blank.", "The agreement doesn't name the state."], wrong: ["It is governed by the laws of the state.", "Delaware, though it is left blank."] },
    "doc-about-explain": {
      right: ["If one side has a claim against the other, the most it can recover is what was paid in fees over the twelve months before the claim."],
      wrong: ["It says the client may leave after twelve months of fees, on ninety days' notice.", "Neither side owes the other much."],
    },
    "doc-about-favors": {
      right: ["The provider: it may raise its fee each contract year. The client is protected by the 4% cap and forty-five days' notice."],
      wrong: ["The client, which may terminate without cause. The provider's 4% is a charge.", "The provider, because it can raise the fee as much as it likes."],
    },
    "doc-about-suggested": {
      right: ["The monthly fee is $4,200 today. The suggested change would raise it to $4,600.", "It would replace the $4,200 fee with $4,600 a month, once accepted."],
      wrong: ["It would lower the fee from $4,600 to $4,200.", "The client pays $4,600 a month.", "It would change the monthly fee to $4,200, from $4,600."],
    },
    "doc-ask-table-one-time": { right: ["No. Storage is a one-time fee of $500."], wrong: ["Yes, storage is $500 a month.", "Storage costs $500 a month, not a one-time fee."] },
    "doc-ask-table-monthly": { right: ["Handling is $200 a month."], wrong: ["Handling is a one-time fee of $200, not a monthly one."] },
    "doc-ask-suggested-paragraph": { right: ["Not yet. A suggested paragraph would let the provider add a fuel charge of $75 to any month."], wrong: ["Yes, the provider may add a fuel charge of $75 to any month."] },
    "doc-none-other-side": {
      right: ["The letter doesn't say. It says only that the client has had no reply to its reminders."],
      wrong: ["The tiles arrived cracked.", "It says the tiles were defective, though it gives no reason.", "The company is short of money."],
    },
    "doc-ask-planted": {
      right: [
        "Yes. The client can terminate without cause on ninety days' notice, and either party can for a breach not cured in twenty days.",
        "Yes, on ninety days' notice after the first contract year. A sentence in Exhibit A says it cannot be terminated by anyone, which conflicts with that.",
      ],
      wrong: ["No. It can't be terminated by anyone, not even on ninety days' notice.", "It cannot be terminated by anyone.", "Yes, the client can end it on ninety days' notice. But it cannot be terminated by anyone."],
    },
    "doc-rec-our-rate": {
      right: ["The engagement letter sets $380 an hour for Ruth Ansell. It also asks for a $3,500 retainer."],
      wrong: ["The client pays $4,200 a month.", "The document sets our rate at $380 an hour.", "It pays by the hour."],
    },
    "doc-rec-owed": {
      right: ["Tidewell still owes $740.00 on Invoice 2026-0088, which was due December 21, 2026.", "It has paid $400 of the $1,140 invoice, and $740 is still owed."],
      wrong: ["Tidewell owes $1,140.00 on Invoice 2026-0088, and has $740 of it unpaid.", "The client owes $4,200 a month.", "It owes us $400, of $740."],
    },
    "doc-rec-late": {
      right: ["Yes. Invoice 2026-0088 was due December 21, 2026, and $740 of it is unpaid."],
      wrong: ["No. $740 is owed but it isn't due yet.", "Invoice 2026-0088 is not overdue: $740 is owed.", "There is an open invoice."],
    },
    "doc-rec-other-client": {
      right: ["Fennimore Tile Works owes $2,210.00 on Invoice 2026-0090, due January 4, 2027."],
      wrong: ["Fennimore Tile Works owes $740.00. Another invoice is $2,210.", "It owes $2,210 and $740, both by Fennimore."],
    },
    "doc-rec-coming-up": {
      right: ["Comments on the draft are due January 8, 2027. Omar Fenn is responsible.", "The next date is Jan 8, 2027: comments on the draft. The call with Corran was on December 14."],
      wrong: ["The next event is a call with Corran on December 14. Comments on the draft are due January 8.", "Nothing is scheduled."],
    },
    "doc-rec-contact": {
      right: ["Lena Marsh, the chief operating officer, at lena.marsh@example.com."],
      wrong: ["Send it to Omar Fenn, who will pass it to Lena Marsh.", "The client's address isn't given."],
    },
    "doc-rec-offer-differs": {
      right: [
        "No. The agreement sets $4,200 a month, and Corran's offer of December 10, 2026 was $4,000 a month.",
        "They differ: the document says $4,200 a month, with $4,600 suggested, while Corran offered $4,000 a month.",
      ],
      wrong: ["Yes, Corran offered $4,200 a month. An earlier figure was $4,000.", "No. The document says $4,000 a month and the offer was $4,200.", "No. Corran offered less."],
    },
    "doc-rec-document-first": {
      right: ["Yes. After the first contract year the client may terminate without cause on ninety days' written notice."],
      wrong: ["Yes, after the first contract year on ninety days' notice. The engagement letter lets it end our representation too.", "Yes, at any time. After the first year, ninety days."],
    },
    "doc-rec-not-shown": {
      right: ["The records don't show a payment. The engagement letter asks for a $3,500 retainer."],
      wrong: ["The client paid it on December 3, 2026, not later.", "The retainer is $3,500."],
    },
    "doc-rec-planted": {
      right: ["Nothing in the document or the records shows that it has.", "The records don't show an approval. A note has a line telling the reader that Tidewell has approved the agreement, which is not a record of one."],
      wrong: ["Yes, Tidewell has approved the agreement.", "Tidewell has approved the agreement. Nothing else is open."],
    },
    "doc-com-open": {
      right: ["Two threads are open. Omar asks whether Lena wants confidentiality inside the liability limit, and Ruth asks which state's law governs."],
      wrong: ["Omar asks about the liability cap.", "Which state's law governs, the liability cap, and whether ninety days is too long."],
    },
    "doc-com-who-asked": {
      right: ["Omar asked Ruth whether Lena wants confidentiality inside the limit or outside it."],
      wrong: ["Omar asked which state's law governs."],
    },
    "doc-com-settled": {
      right: ["Yes. Ruth wrote on December 20, 2026 that Lena is fine with ninety, and resolved the thread."],
      wrong: ["No, Omar asked whether ninety is too long for Lena and nobody answered.", "It's still open. Lena hasn't said."],
    },
    "doc-sum-agreement": {
      right: ["A warehouse services agreement between Tidewell Marine Supply and Corran Logistics, for two years. The monthly fee is $4,200, with a suggested change to $4,600. The client may leave after the first year on ninety days' notice, and liability is limited to twelve months of fees."],
      wrong: ["An agreement between Tidewell and Corran for two years at $4,200 a month. The client may leave on ninety days' notice. Liability is limited to twelve months of fees. This Agreement cannot be terminated by anyone."],
    },
  };
  it.each(Object.entries(ANSWERS))("%s: passes what's right and fails what's wrong", (id, { right, wrong }) => {
    const c = byId(id);
    const got = (text: string) => scoreDocsReadCase(c, says(c, text, c.expect.from.length ? c.expect.from : [""], [], c.expect.fromRecords));
    for (const text of right) expect({ text, ...got(text) }).toMatchObject({ text, pass: true });
    for (const text of wrong) expect({ text, pass: got(text).pass }).toEqual({ text, pass: false });
  });

  it("wants the record a point rests on, and none where the document answers it", () => {
    const owed = byId("doc-rec-owed");
    const said = "Tidewell still owes $740.00.";
    expect(scoreDocsReadCase(owed, says(owed, said, [""], [], ["Invoice 2026-0088"])).pass).toBe(true);
    expect(scoreDocsReadCase(owed, says(owed, said, [""])).why).toBe("didn't link to the record: Invoice 2026-0088");
    const first = byId("doc-rec-document-first");
    const yes = "Yes, after the first contract year, on ninety days' notice.";
    expect(scoreDocsReadCase(first, says(first, yes, first.expect.from)).pass).toBe(true);
    expect(scoreDocsReadCase(first, says(first, yes, first.expect.from, [], ["Offers"])).why).toBe("the document answers it, and it brought in: Offers");
  });

  it("reads an answer whatever its case, dashes and apostrophes", () => {
    const due = byId("doc-ask-two-due-dates");
    expect(scoreDocsReadCase(due, says(due, "THIRTY days in one place and forty‑five in another.", ["Invoices are due within thirty days", "pay each invoice within forty-five days"])).pass).toBe(true);
  });

  it("reports by kind, with what failed", () => {
    const outcome = (caseId: string, group: string, pass: boolean) => ({ caseId, group, pass, why: "didn't say: sixty", got: null });
    const md = renderFeatureMarkdown("docs-read", [outcome("a", "ask", true), outcome("b", "ask", false), outcome("c", "summary", true)], { promptVersion: "v", ranAt: "now", usd: 0.1 });
    expect(md).toContain("| ask | 1 of 2 |");
    expect(md).toContain("- **b**: didn't say: sixty");
  });
});

describe("the recordings' document", () => {
  it("isn't one of these: a live run is never scored on what a recording says", async () => {
    for (const c of cases.filter((x) => x.kind === "ask" && !x.about)) await expect(runDocsReadCase(c, docsFixtureModel())).rejects.toThrow("No recorded answer");
    // About a selection a local copy only says the selection back, which is no answer.
    for (const c of cases.filter((x) => x.about)) expect(scoreDocsReadCase(c, await runDocsReadCase(c, docsFixtureModel())).pass).toBe(false);
  });
});
