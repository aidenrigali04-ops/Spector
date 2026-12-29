import { describe, expect, it } from "vitest";
import { proofPart } from "../docs/proofread";
import { asksToImprove, brokenReferences, fixIn, numberedSections, sectionsMissing, sectionToAdd } from "./improve";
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
    for (const yes of ["Improve it", "improve this agreement", "Are there any undefined terms?", "check the cross-references", "Any inconsistent amounts or dates?"]) expect(asksToImprove(yes), yes).toBe(true);
    for (const no of ["Improve section 3 for the client", "What's in it?", "check it", "Is anything missing from it?"]) expect(asksToImprove(no), no).toBe(false);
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
    expect(missing(doc)[0]).toMatchObject({ after: ["Confidentiality", "Work"], before: ["Notices"] });
    expect(missing(TEMPLATE)).toEqual([]);
  });

  it("is a part of a section that's there, beside the parts it has", () => {
    const template = "# A\n\n## Fees\n\n### Rates\n\nHourly rates apply to all work done.\n\n### Interest\n\nLate invoices bear interest at one percent monthly.\n\n## Term\n\nOne year.";
    const [interest] = missing("# A\n\n## Fees\n\n### Rates\n\nFlat.\n\n## Term\n\nOne year.", template);
    expect(interest).toMatchObject({ title: "Interest", after: ["Rates", "Fees"], before: [] });
  });
});

describe("where it goes in", () => {
  const add = (markup: string, template = TEMPLATE) => {
    const doc = markupToDoc(markup);
    const { spot, nodes } = sectionToAdd(doc, missing(markup, template)[0]!);
    return { spot, before: doc.content[spot - 1] && textOf(doc.content[spot - 1]!), lines: nodes.map(textOf) };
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
    // And has none where they don't.
    expect(add("# S\n\n## Work\n\nAll.\n\n## Notices\n\nBy email.", template).lines[0]).toBe("Disputes");
  });
});
