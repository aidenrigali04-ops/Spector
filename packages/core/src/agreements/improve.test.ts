import { describe, expect, it } from "vitest";
import { proofPart } from "../docs/proofread";
import { asksToImprove, brokenReferences, fixIn, numberedSections, sectionsMissing, sectionToAdd, stillSays } from "./improve";
import { markupToDoc } from "./markup";
import { textOf } from "./headings";
import { agreementPassages } from "./readable";

/* What code finds to put right in a draft (AI in Agreements, part 4): references that lead nowhere, and what its template has. */

const broken = (markup: string, title = "Services agreement") => {
  const doc = markupToDoc(markup);
  const { content, passages } = agreementPassages(doc, {});
  return brokenReferences(title, doc, passages, proofPart(content).pieces);
};
const said = (markup: string, title?: string) => broken(markup, title).map((r) => `${r.to} ×${r.at.length}`);

const BODY = "# Services agreement\n\n## 1. Work\n\nThe work is set out here.\n\n## 2. Fees\n\n2.1 Fees are due monthly.\n\n2.2 Late fees follow.\n\n## 3. Term\n\nOne year.\n\n";

describe("a request for this check", () => {
  it("is one that asks for it and nothing else", () => {
    for (const yes of ["Improve it", "improve this agreement", "Can you improve our draft, please?", "Are there any undefined terms?", "check the cross-references", "Any inconsistent amounts or dates?", "Find the loose ends", "Look for broken references and undefined terms in this contract", "Compare it with our template"])
      expect(asksToImprove(yes), yes).toBe(true);
    for (const no of ["Improve section 3 for the client", "Improve this clause", "What's in it?", "check it", "Is anything missing from it?", "Is there any reference to dates in this agreement?", "Can you find any reference to amounts in the contract?", "Are the dates in it for our side?"])
      expect(asksToImprove(no), no).toBe(false);
  });
});

describe("what a change is copied from", () => {
  it("is still there while it has the same words around it, whatever else of its paragraph changes", () => {
    const was = "The Customer pays $4,500 per month. Late fees are extra.";
    expect(stillSays(was, was, "$4,500 per month")).toBe(true);
    expect(stillSays("The Client pays $4,500 per month. Late fees are waived.", was, "$4,500 per month")).toBe(true);
    for (const now of ["The Customer pays $5,200 per month. Late fees are extra.", "The Customer pays $4,500 per year. Late fees are extra.", ""]) expect(stillSays(now, was, "$4,500 per month"), now).toBe(false);
    for (const now of ["It is $4,500 million now.", "It is $4,500,000 now.", "It is $14,500 now.", "It is $4,500.50 now."]) expect(stillSays(now, "It is $4,500 now.", "$4,500"), now).toBe(false);
    // One half of "thirty (60)", corrected by hand.
    expect(stillSays("Due in sixty (60) days.", "Due in thirty (60) days.", "thirty")).toBe(false);
    expect(stillSays("Due in thirty (30) days.", "Due in thirty (60) days.", "60")).toBe(false);
  });
});

describe("references that lead nowhere", () => {
  it("is a number no section has, with each place it's at, and the digits alone to change", () => {
    expect(said(`${BODY}Fees stop under Section 9. See Sections 2 and 9, and § 2.4.`)).toEqual(["Section 9 ×2", "Section 2.4 ×1"]);
    const [nine] = broken(`${BODY}Fees stop under Section 9.`);
    const { piece, from, to } = nine!.at[0]!;
    expect(fixIn(piece, from, to, "3")).toMatchObject({ was: "9", now: "3", before: "Fees stop under Section ", after: "." });
    expect(numberedSections(markupToDoc(BODY), {}).map((s) => `${s.number} ${s.title}`)).toContain("3 Term");
  });

  it("is not one that's there, one under a section that numbers nothing, or a heading's own", () => {
    expect(said(`${BODY}Sections 1 through 3 stay. Section 2.1 too. Section 3.2 may be a list's. Section 2(b) as well.`)).toEqual([]);
  });

  it("is not another document's, or the law's", () => {
    for (const s of ["Section 9 of the Lease applies.", "Section 9 of the Agreement dated May 1, 2026 applies.", "Under Civil Code § 17 it stands.", "The Copyright Act, Section 10, applies.", "Article 9 of Title 4 applies.", "Section 17a applies.", "Section 1983 applies."])
      expect(said(BODY + s), s).toEqual([]);
    for (const s of ["Section 9 of this Agreement applies.", "Section 9 above applies.", "Section 9(b) of the Agreement applies."]) expect(said(BODY + s), s).toEqual(["Section 9 ×1"]);
    // What the sentence goes on to say is no section, and one in a list is.
    for (const s of ["Under Section 3, 30 days' notice is needed.", "Under Section 3, 30-day notices are.", "By Section 3, 45 people may come.", "Sections 1, 2, and 30 days later.", "Section 3 or 30 June."]) expect(said(BODY + s), s).toEqual([]);
    expect(said(`${BODY}Sections 3, 8 and 9 may end.`)).toEqual(["Section 8 ×1", "Section 9 ×1"]);
    // An amendment speaks of the sections of what it amends.
    const amendment = BODY.replace("# Services agreement", "# First amendment");
    expect(said(`${amendment}Section 9 is deleted.`)).toEqual([]);
    expect(said(`${amendment}Section 9 of this Amendment holds.`)).toEqual(["Section 9 ×1"]);
    expect(said("Section 9 is deleted.", "First amendment")).toEqual([]);
    expect(said(`${BODY}Section 9 is deleted.`, "Services agreement · Lease renewal")).toEqual(["Section 9 ×1"]);
  });

  it("is an exhibit that isn't in it, and not one that is", () => {
    expect(said(`${BODY}The rates are in Exhibit A, and the plan in Exhibit B.\n\n## Exhibit A: Rates\n\nHourly.`)).toEqual(["Exhibit B ×1"]);
    expect(said(`${BODY}Exhibit C lists the rates.`)).toEqual(["Exhibit C ×1"]);
  });
});

const TEMPLATE = "# Services agreement\n\n## Work\n\nThe Firm does the work described here.\n\n## Confidentiality\n\nEach party keeps the other's confidential information secret for two years.\n\n## Disputes\n\nThe parties meet to settle a dispute before either files a claim in court.\n\n## Notices\n\nNotices go to the addresses below by courier.\n\n## Signatures\n\n[[signature:client]]";
const missing = (markup: string, template = TEMPLATE) => sectionsMissing(markupToDoc(markup), {}, markupToDoc(template));

describe("what the template has and the agreement doesn't", () => {
  it("is each section with nothing like it here, and not one called something else", () => {
    const doc = "# Services agreement\n\n## Work\n\nIt does all of it.\n\n## Keeping secrets\n\nEach party keeps the other's confidential information secret for three years.\n\n## Notices\n\nBy email.";
    expect(missing(doc).map((s) => s.title)).toEqual(["Disputes"]);
    expect(missing(doc)[0]).toMatchObject({ after: ["Confidentiality", "Work"], before: ["Notices"], over: null });
    expect(missing(TEMPLATE)).toEqual([]);
  });

  it("is a part of a section that's there, beside the parts it has", () => {
    const template = "# A\n\n## Fees\n\n### Rates\n\nHourly rates apply to all work done.\n\n### Interest\n\nLate invoices bear interest at one percent monthly.\n\n## Term\n\nOne year.";
    const [interest] = missing("# A\n\n## Fees\n\n### Rates\n\nFlat.\n\n## Term\n\nOne year.", template);
    expect(interest).toMatchObject({ title: "Interest", after: ["Rates"], before: [], over: "Fees" });
  });
});

describe("where it goes in", () => {
  const add = (markup: string, template = TEMPLATE) => {
    const doc = markupToDoc(markup);
    const { spot, nodes, check } = sectionToAdd(doc, missing(markup, template)[0]!);
    return { spot, before: doc.content[spot - 1] && textOf(doc.content[spot - 1]!), lines: nodes.map(textOf), check };
  };
  it("is after the section it follows in the template, or before the one it comes before, or at the end", () => {
    expect(add("# S\n\n## Work\n\nAll.\n\n## Confidentiality\n\nYes.\n\n## Notices\n\nBy email.")).toMatchObject({ before: "Yes.", lines: ["Disputes", expect.stringContaining("The parties meet")] });
    expect(add("# S\n\n## Disputes\n\nNone.\n\n## Work\n\nAll.", "# S\n\n## Scope\n\nThe scope covers advising on leases.\n\n## Disputes\n\nNone.").before).toBe("S");
    expect(add("# S\n\n## Odd\n\nAll.", "# S\n\n## Scope\n\nThe scope covers advising on leases.").before).toBe("All.");
  });

  it("is the next number where the sections have them, so none of the others changes", () => {
    const numbered = "# S\n\n## 1. Work\n\nAll.\n\n## 2. Confidentiality\n\nYes.\n\n## 3. Notices\n\nBy email.\n\n## Exhibit A\n\nRates.";
    expect(add(numbered)).toMatchObject({ before: "By email.", lines: ["4. Disputes", expect.any(String)] });
    const template = "# S\n\n## 1. Work\n\nAll.\n\n## 2. Disputes\n\n2.1 The parties meet to settle first.\n\n2.2 Then either files a claim in court.";
    expect(add(numbered, template).lines).toEqual(["4. Disputes", "4.1 The parties meet to settle first.", "4.2 Then either files a claim in court."]);
    // And nothing in it has one where they don't.
    expect(add("# S\n\n## Work\n\nAll.\n\n## Notices\n\nBy email.", template).lines).toEqual(["Disputes", "The parties meet to settle first.", "Then either files a claim in court."]);
  });

  it("is inside the section it's a part of, numbered as one of its parts, whichever of them this has", () => {
    const template = "# S\n\n## 1. Work\n\nAll.\n\n## 2. Fees\n\n### 2.1 Rates\n\nEach hour is charged at the posted rate for whoever does it.\n\n### 2.2 Interest\n\nLate invoices bear interest.\n\n## 3. Notices\n\nBy email.";
    const part = (fees: string) => add(`# S\n\n## 1. Work\n\nAll.\n\n## 2. Fees\n\n${fees}\n\n## 3. Notices\n\nBy email.`, template);
    expect(part("### 2.1 Interest\n\nLate invoices bear interest.")).toMatchObject({ before: "Late invoices bear interest.", lines: ["2.2 Rates", expect.any(String)] });
    expect(part("They are due monthly.")).toMatchObject({ before: "They are due monthly.", lines: ["2.1 Rates", expect.any(String)] });
    expect(part("2.1 They are due monthly.\n\n2.2 They are paid by wire.")).toMatchObject({ before: "2.2 They are paid by wire.", lines: ["2.3 Rates", expect.any(String)] });
  });

  it("points where it did: its own numbers go with it, and the rest are named to check, unless they're the same here", () => {
    const template = "# S\n\n## 1. Work\n\nAll.\n\n## 2. Fees\n\nMonthly.\n\n## 3. Disputes\n\n3.1 The parties meet to settle first.\n\n3.2 After the meeting in Section 3.1, either files a claim under Section 1, and the fees follow Sections 2 and 3. Section 9 of the Lease stays.";
    const doc = "# S\n\n## 1. Work\n\nAll.\n\n## 2. Notices\n\nBy email.\n\n## 3. Fees\n\nMonthly.\n\n## 4. Term\n\nOne year.";
    expect(add(doc, template)).toMatchObject({
      lines: ["5. Disputes", "5.1 The parties meet to settle first.", "5.2 After the meeting in Section 5.1, either files a claim under Section 1, and the fees follow Sections 2 and 5. Section 9 of the Lease stays."],
      check: ["Section 2 (“Fees” in the template)"],
    });
    // Where nothing is numbered, none of them can be followed.
    expect(add("# S\n\n## Work\n\nAll.\n\n## Fees\n\nMonthly.", template).check).toEqual(["Section 3.1", "Section 1 (“Work” in the template)", "Section 2 (“Fees” in the template)", "Section 3 (“Disputes” in the template)"]);
  });

  it("is with the exhibits, after the signatures, when it's one, and has its letter and no number", () => {
    const body = "# S\n\n## 1. Work\n\nAll.\n\n## 2. Notices\n\nBy email.\n\n[[signature:client]]\n\n";
    const template = `${body}## Exhibit A: Rates\n\nEach hour of the firm's work is charged at its posted rate.\n\n## Exhibit B: Map\n\nThe north dock.`;
    expect(add(body, `${body}## Exhibit A: Rates\n\nEach hour of the firm's work is charged at its posted rate.`)).toMatchObject({ spot: markupToDoc(body).content.length, lines: ["Exhibit A: Rates", expect.any(String)] });
    const doc = `${body}## Exhibit B: Map\n\nThe north dock.`;
    expect(add(doc, template)).toMatchObject({ spot: markupToDoc(doc).content.length - 2, lines: ["Exhibit A: Rates", expect.any(String)] });
  });

  it("opens with its variable when that's all its heading has after the number, and never with an empty piece of text", () => {
    const template = "# S\n\n## 1. Work\n\nAll.\n\n## 2. {{Client.Name}}\n\nThe client keeps its records and gives the firm copies.";
    for (const [doc, opens] of [["# S\n\n## Work\n\nAll.", undefined], ["# S\n\n## 1. Work\n\nAll.\n\n## 2. Notices\n\nBy email.", "3. "]] as const) {
      const d = markupToDoc(doc);
      const [section] = sectionsMissing(d, { "Client.Name": "Tidewell" }, markupToDoc(template));
      const [heading] = sectionToAdd(d, section!, { "Client.Name": "Tidewell" }).nodes;
      expect(heading!.content!.map((n) => (n.type === "text" ? n.text : n.type))).toEqual([...(opens ? [opens] : []), "agreementVariable"]);
    }
  });
});
