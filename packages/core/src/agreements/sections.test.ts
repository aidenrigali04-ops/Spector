import { describe, expect, it } from "vitest";
import { docToMarkup, markupToDoc, type PMDoc } from "./markup";
import { readFileSync } from "node:fs";
import { insertDoc, insertMarkup } from "./body";
import { fieldsIn } from "./fields";
import { dropSpots, grabAt, inStyle, nextSpot, openSpots, planMove, planRemove, rearrange, sectionsLike, sectionsNamed, sectionsOf, signingFrom, spotAfter, textEnd, unnumbered } from "./sections";

const letter = (...blocks: string[]) => markupToDoc(blocks.join("\n\n"));
const titles = (doc: PMDoc) => sectionsOf(doc).map((s) => s.title);
const lines = (doc: PMDoc) => docToMarkup(doc).split("\n\n");
const at = (doc: PMDoc, starts: string) => {
  const i = doc.content.findIndex((b) => docToMarkup({ type: "doc", content: [b] }).replace(/^[#* ]+/, "").startsWith(starts));
  if (i < 0) throw new Error(`no block starts “${starts}”`);
  return i;
};
/** Picks up what starts with `what` and puts it down before what starts with `before`. */
function move(doc: PMDoc, what: string, before: string) {
  const plan = planMove(doc, grabAt(doc, at(doc, what))!, at(doc, before));
  return plan && { ...plan, doc: rearrange(doc, plan) };
}

const FEE = letter(
  "# Hourly fee agreement",
  "This agreement is between the Client and the Firm.",
  "## Rates",
  "The Firm bills for time in tenths of an hour.",
  "- Partners: $450",
  "## Costs",
  "The Client pays costs as they come up.",
  "### Experts",
  "The Firm asks before it hires one.",
  "## Invoices",
  "Invoices are due monthly.",
  "[[initials:client]]",
  "**Client**",
  "[[signature:client]]",
  "[[date:client]]",
  "**{{Firm.Name}}**",
  "[[signature:firm]]",
);

describe("an agreement's sections", () => {
  it("are its headings with what's under them, a smaller one inside the one above, never the title", () => {
    expect(sectionsOf(FEE).map((s) => [s.title, s.from, s.to])).toEqual([
      ["Rates", 2, 5],
      ["Costs", 5, 9],
      ["Experts", 7, 9],
      ["Invoices", 9, 12],
    ]);
  });

  it("leave the signature block at the end, and keep a short last sentence and its initials", () => {
    // Invoices ends after its initials: "Invoices are due monthly." isn't a label over a signature.
    expect(sectionsOf(FEE).at(-1)!.to).toBe(12);
  });

  it("leave the words that lead into the signatures with them", () => {
    const doc = letter(
      "# NDA",
      "## Term",
      "It lasts two years from the date it is signed by both parties.",
      "IN WITNESS WHEREOF, the parties have signed this agreement on the dates written below.",
      "Acme Inc.",
      "By: [[signature:party_a]]",
      "Name: [[name:party_a]]",
    );
    expect(sectionsOf(doc)).toEqual([{ from: 1, to: 3, level: 2, title: "Term" }]);
  });

  it("keep a signature a section has of its own, and one before an exhibit isn't the last section's", () => {
    const doc = letter(
      "# Fee agreement",
      "## Arbitration",
      "Any dispute between us is settled by an arbitrator, not by a court or a jury.",
      "[[signature:client]]",
      "## Term",
      "This agreement lasts until the matter closes and the file is returned.",
      "**Client**",
      "[[signature:client]]",
      "# Exhibit A",
      "The rates the Firm charges for each of its lawyers are listed here.",
    );
    expect(sectionsOf(doc).map((s) => [s.title, s.from, s.to])).toEqual([
      ["Arbitration", 1, 4],
      ["Term", 4, 6],
      ["Exhibit A", 8, 10],
    ]);
  });

  it("don't count a heading over nothing but the signatures", () => {
    expect(titles(letter("# NDA", "## Term", "It lasts two years.", "## Signatures", "**Client**", "[[signature:client]]"))).toEqual(["Term"]);
    const doc = letter("# NDA", "## Term", "It lasts two years.", "## Signatures", "**Client**", "[[signature:client]]");
    expect(sectionsOf(doc)[0]!.to).toBe(3);
  });

  it("are read from headings set in bold in their own paragraph too", () => {
    const doc = letter("# Letter", "**1. Scope.** We act for you in the lease.", "It ends when the lease is signed.", "**2. Fees**", "Our rate is $450.");
    expect(sectionsOf(doc).map((s) => [s.title, s.from, s.to])).toEqual([
      ["1. Scope", 1, 3],
      ["2. Fees", 3, 5],
    ]);
    // The last of them keeps its words, with nothing under it but the signatures.
    const signed = letter("# Letter", "**1. Scope.** We act for you in the lease.", "**Client**", "[[signature:client]]");
    expect(sectionsOf(signed).map((s) => [s.title, s.from, s.to])).toEqual([["1. Scope", 1, 2]]);
  });
});

describe("picking up and putting down", () => {
  it("takes a heading's whole section, one block otherwise, and never the title", () => {
    expect(grabAt(FEE, 0)).toBeNull();
    expect(grabAt(FEE, 99)).toBeNull();
    expect(grabAt(FEE, 5)).toMatchObject({ from: 5, to: 9, section: { title: "Costs" } });
    expect(grabAt(FEE, 6)).toEqual({ from: 6, to: 7, section: null });
  });

  it("lands a section only between sections, and before the signatures", () => {
    // Rates: before Invoices, or after it; not inside Costs, not under the signatures, not where it is.
    expect(dropSpots(FEE, grabAt(FEE, 2)!)).toEqual([9, 12]);
    // Costs: before Rates, or after Invoices.
    expect(dropSpots(FEE, grabAt(FEE, 5)!)).toEqual([2, 12]);
    // A smaller one goes to the end of any bigger one.
    expect(dropSpots(FEE, grabAt(FEE, 7)!)).toEqual([5, 12]);
  });

  it("lands one block anywhere after the title", () => {
    expect(dropSpots(FEE, grabAt(FEE, 3)!)).toEqual([1, 2, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
    expect(planMove(FEE, grabAt(FEE, 3)!, 0)).toBeNull();
    const untitled = letter("First.", "Second.");
    expect(dropSpots(untitled, grabAt(untitled, 1)!)).toEqual([0]);
  });

  it("refuses a place it can't go", () => {
    expect(planMove(FEE, grabAt(FEE, 2)!, 6)).toBeNull();
    expect(planMove(FEE, grabAt(FEE, 2)!, 17)).toBeNull();
    expect(planMove(FEE, grabAt(FEE, 2)!, 2)).toBeNull();
  });

  it("steps up and down, and stops at each end", () => {
    const costs = grabAt(FEE, 5)!;
    expect([nextSpot(FEE, costs, "up"), nextSpot(FEE, costs, "down")]).toEqual([2, 12]);
    expect(nextSpot(FEE, grabAt(FEE, 2)!, "up")).toBeNull();
    expect(nextSpot(FEE, grabAt(FEE, 9)!, "down")).toBeNull();
  });

  it("moves everything in the section, its smaller sections too, and nothing else", () => {
    const moved = move(FEE, "Costs", "Rates")!;
    expect(lines(moved.doc).filter((l) => l.startsWith("#"))).toEqual(["# Hourly fee agreement", "## Costs", "### Experts", "## Rates", "## Invoices"]);
    expect(lines(moved.doc).slice(-5)).toEqual(lines(FEE).slice(-5));
    expect([...moved.doc.content].map((b) => JSON.stringify(b)).sort()).toEqual([...FEE.content].map((b) => JSON.stringify(b)).sort());
    expect(moved.edits).toEqual([]);
  });
});

describe("numbered sections", () => {
  const numbered = letter(
    "# Engagement letter",
    "We are glad to act for you.",
    "## 1. Scope",
    "We act in the lease. Our fees are in Section 2.",
    "## 2. Fees",
    "2.1 Our rate is $450 an hour.",
    "2.2 We ask for a retainer, subject to Section 2.1.",
    "## 3. Ending",
    "Either of us may end this. Sections 1 and 2 still apply, and so does Rule 1.16.",
  );

  it("stay in order once one moves, with the numbered paragraphs inside them", () => {
    const moved = move(numbered, "2. Fees", "1. Scope")!;
    expect(lines(moved.doc)).toEqual([
      "# Engagement letter",
      "We are glad to act for you.",
      "## 1. Fees",
      "1.1 Our rate is $450 an hour.",
      "1.2 We ask for a retainer, subject to Section 2.1.",
      "## 2. Scope",
      "We act in the lease. Our fees are in Section 2.",
      "## 3. Ending",
      "Either of us may end this. Sections 1 and 2 still apply, and so does Rule 1.16.",
    ]);
  });

  it("say what in the text still points at the old numbers, and nothing that doesn't", () => {
    expect(move(numbered, "2. Fees", "1. Scope")!.mentions).toEqual(["Section 2", "Section 2.1", "Sections 1 and 2"]);
    // Scope and Fees keep their numbers when nothing moves past them.
    const swapped = letter("# L", "## 1. A", "See Section 1.", "## 2. B", "Words.", "## 3. C", "Words.");
    expect(move(swapped, "3. C", "2. B")!.mentions).toEqual([]);
  });

  it("don't take a section's own heading, or a statute, for something pointing at it", () => {
    const doc = letter("# L", "Under 15 U.S.C. § 7001 this is valid.", "**Section 1. Scope.** We act for you.", "**Section 2. Fees.** We bill monthly.");
    const moved = move(doc, "Section 2.", "Section 1.")!;
    expect(moved.mentions).toEqual([]);
    expect(lines(moved.doc).slice(2)).toEqual(["**Section 1. Fees.** We bill monthly.", "**Section 2. Scope.** We act for you."]);
  });

  it("renumber numbered paragraphs moved within their section", () => {
    const moved = move(numbered, "2.2 We", "2.1 Our")!;
    expect(lines(moved.doc).slice(5, 7)).toEqual(["2.1 We ask for a retainer, subject to Section 2.1.", "2.2 Our rate is $450 an hour."]);
    expect(moved.mentions).toEqual(["Section 2.1"]);
  });

  it("are left as they were when they weren't in order to begin with", () => {
    const doc = letter("# L", "## 1. A", "Words.", "## 4. B", "Words.", "## 5. C", "Words.");
    expect(move(doc, "5. C", "1. A")!.edits).toEqual([]);
  });

  it("count afresh in each section when that's how they ran", () => {
    const doc = letter("# L", "## Scope", "### 1. Work", "Words.", "### 2. Limits", "Words.", "## Fees", "### 1. Rates", "Words.", "### 2. Costs", "Words.");
    const moved = move(doc, "2. Costs", "Fees")!;
    expect(lines(moved.doc).filter((l) => l.startsWith("###"))).toEqual(["### 1. Work", "### 2. Limits", "### 3. Costs", "### 1. Rates"]);
  });

  it("skip the sections that have no number, and a sentence that opens with one", () => {
    const doc = letter("# L", "## Background", "30 days is the usual term.", "## 1. A", "Words.", "## 2. B", "Words.");
    const moved = move(doc, "2. B", "Background")!;
    expect(lines(moved.doc).filter((l) => l.startsWith("##"))).toEqual(["## 1. B", "## Background", "## 2. A"]);
    expect(lines(moved.doc)).toContain("30 days is the usual term.");
  });

  it("keep their bold and the rest of the line as written", () => {
    const doc = letter("# L", "**1. Scope.** We act for {{Client.Name}}.", "**2. Fees.** Our rate is $450.");
    const moved = move(doc, "2. Fees", "1. Scope")!;
    expect(lines(moved.doc).slice(1)).toEqual(["**1. Fees.** Our rate is $450.", "**2. Scope.** We act for {{Client.Name}}."]);
  });

  it("close up when one is taken out, and say what pointed at it", () => {
    const doc = letter("# L", "## 1. A", "As Section 2 says, and Section 1 too.", "## 2. B", "Words.", "## 3. C", "Words.");
    const plan = planRemove(doc, grabAt(doc, at(doc, "2. B"))!);
    expect(lines(rearrange(doc, plan))).toEqual(["# L", "## 1. A", "As Section 2 says, and Section 1 too.", "## 2. C", "Words."]);
    expect(plan.mentions).toEqual(["Section 2"]);
  });
});

describe("a section named in words", () => {
  const doc = letter("# L", "## 1. Fees", "Words.", "## 2. Costs and fees", "Words.", "## 3. Term.", "Words.", "## 4. Term", "Words.");
  const named = (name: string) => sectionsNamed(doc, name).map((s) => s.title);

  it("is the one called that, with its number or without, before any that only says it", () => {
    expect(named("fees")).toEqual(["1. Fees"]);
    expect(named("1. Fees")).toEqual(["1. Fees"]);
    expect(named("Section 2. Costs and fees")).toEqual(["2. Costs and fees"]);
    expect(named("Notices")).toEqual([]);
  });

  it("is never one that only says it: that's something to ask about", () => {
    expect(named("Costs")).toEqual([]);
    expect(sectionsLike(doc, "costs").map((s) => s.title)).toEqual(["2. Costs and fees"]);
    const ending = letter("# L", "## 1. Fees", "Words.", "## 2. Termination", "Words.");
    expect(sectionsNamed(ending, "Term")).toEqual([]);
  });

  it("is read with its variables filled in", () => {
    const work = letter("# L", "## Work for {{Client.Name}}", "Words.");
    expect(sectionsNamed(work, "Work for Bellhaven", { "Client.Name": "Bellhaven" })).toHaveLength(1);
  });

  it("is every one it could mean, when that's more than one", () => {
    expect(named("Term")).toEqual(["3. Term.", "4. Term"]);
    expect(named("4. Term")).toEqual(["4. Term"]);
  });

  it("drops only a number that is one", () => {
    expect(["2. Fees", "2.1 Fees", "Section 3 Fees", "§ 4 Fees", "Fees", "2026 fees"].map(unnumbered)).toEqual(["Fees", "Fees", "Fees", "Fees", "Fees", "2026 fees"]);
  });
});

describe("where something new goes when nothing says where", () => {
  it("is after the agreement's last words, before its signatures", () => {
    expect(textEnd(FEE)).toBe(12);
    expect(textEnd(letter("# NDA", "## Term", "It lasts two years."))).toBe(3);
    expect(textEnd(letter("# NDA"))).toBe(1);
  });

  it("is after the section it's put in when it has a heading of its own, so no words change hands", () => {
    const doc = letter("# L", "Dear client:", "Thank you.", "## Scope", "We act.", "More.", "### Limits", "Not tax.", "## Fees", "We bill monthly.", "**Client**", "[[signature:client]]");
    const big = letter("## Costs", "You pay them.").content;
    const small = letter("### Costs", "You pay them.").content;
    const words = letter("You pay costs.").content;
    const after = (nodes: typeof big, starts: string) => spotAfter(doc, nodes, at(doc, starts));
    // After the opening lines, before the first section.
    expect(after(big, "Dear")).toBe(3);
    expect([after(big, "Scope"), after(big, "We act"), after(big, "Not tax")]).toEqual([8, 8, 8]);
    expect([after(small, "We act"), after(small, "Not tax")]).toEqual([6, 8]);
    expect([after(big, "Fees"), after(big, "We bill")]).toEqual([10, 10]);
    expect([after(words, "Scope"), after(words, "We act")]).toEqual([4, 5]);
    // A letter with no sections: after the paragraph.
    expect(spotAfter(letter("Dear client:", "Thank you.", "Yours,"), big, 1)).toBe(2);
    // One whose sections open in bold keeps them whole.
    expect(spotAfter(letter("# L", "**1. Scope.** We act.", "More.", "**2. Fees.** Monthly."), big, 1)).toBe(3);
  });

  it("knows the lines people sign on, and not an exhibit after them", () => {
    const doc = letter("# L", "## Fees", "We bill you each month for the work.", "**Client**", "[[signature:client]]", "# Exhibit A", "The rates are as follows.");
    expect(doc.content.map((_, i) => signingFrom(doc, i))).toEqual([null, null, null, 3, 3, null, null]);
    const headed = letter("# L", "## Fees", "We bill monthly.", "## Signatures", "**Client**", "[[signature:client]]");
    expect(textEnd(headed)).toBe(3);
    expect(headed.content.map((_, i) => signingFrom(headed, i))).toEqual([null, null, null, 3, 3, 3]);
  });

  it("leaves a blank page with something to write on", () => {
    const only = letter("Just this.");
    expect(rearrange(only, planRemove(only, grabAt(only, 0)!)).content).toEqual([{ type: "paragraph" }]);
  });
});

describe("what the agreement says is never renumbered", () => {
  it("leaves an amendment pointing at the sections it amends", () => {
    const doc = letter("# First amendment", "Section 2 is amended to read: The hourly rate is $500.", "Section 3 is deleted in its entirety.");
    const moved = move(doc, "Section 3", "Section 2")!;
    expect(moved.edits).toEqual([]);
    expect(lines(moved.doc).slice(1)).toEqual(["Section 3 is deleted in its entirety.", "Section 2 is amended to read: The hourly rate is $500."]);
    expect(planRemove(doc, grabAt(doc, 1)!).edits).toEqual([]);
    for (const set of ["**Section 2** is amended to read: $500.", "**Section 12** is deleted.", "**Section 2. Fees** is hereby deleted.", "**Section 2 is deleted in its entirety.**", "## Section 2 is deleted"]) {
      const heading = set.startsWith("#");
      const one = letter("# A", heading ? "## Section 1 is amended" : "**Section 1** is amended.", set, "Words that follow.");
      expect(planMove(one, grabAt(one, 2)!, 1)!.edits, set).toEqual([]);
    }
  });

  it("leaves the limits a survival section puts on each", () => {
    const doc = letter("# L", "## 1. Scope", "We act.", "## 2. Fees", "We bill.", "## 3. Survival", "Section 2 survives the end of this letter.", "Section 3 survives for one year only.");
    expect(move(doc, "Section 3 survives", "Section 2 survives")!.edits).toEqual([]);
    // And says they point at numbers that changed, when they do.
    expect(move(doc, "2. Fees", "1. Scope")!.mentions).toEqual(["Section 2"]);
  });

  it("takes a figure for a figure", () => {
    const doc = letter("# L", "## 1. Late payment", "1.5 percent per month is charged on what is overdue.", "## 2. Fees", "We bill monthly.");
    expect(lines(move(doc, "2. Fees", "1. Late")!.doc)).toContain("1.5 percent per month is charged on what is overdue.");
    const one = letter("# L", "## 1. Late payment", "1.1 Times the rate is charged on what is overdue.", "## 2. Fees", "We bill monthly.");
    expect(move(one, "2. Fees", "1. Late")).toMatchObject({ uncounted: true });
    expect(lines(move(one, "2. Fees", "1. Late")!.doc)).toContain("1.1 Times the rate is charged on what is overdue.");
    // "**30 days** after…" opens no section.
    expect(titles(letter("# L", "**30 days** after the matter ends we return the file.", "**12 Main Street**"))).toEqual([]);
  });

  it("finds what points at a number however it's written", () => {
    const doc = letter("# L", "## 1. Scope", "See Sec. 2, Subsection 2.1 and § 2.2.", "## 2. Fees", "2.1 Our rate is $450.", "2.2 We ask for a retainer.");
    expect(move(doc, "2. Fees", "1. Scope")!.mentions).toEqual(["Sec. 2", "Subsection 2.1", "§ 2.2"]);
  });
});

describe("numbering Spector can't count", () => {
  const uncounted = (doc: PMDoc, what: string, before: string) => move(doc, what, before)!.uncounted;

  it("is left as it was, and said so when it reads wrong", () => {
    expect(uncounted(letter("# L", "## I. Scope", "We act.", "## II. Fees", "We bill."), "II. Fees", "I. Scope")).toBe(true);
    expect(uncounted(letter("# L", "## Article I Scope", "We act.", "## Article II Fees", "We bill."), "Article II", "Article I ")).toBe(true);
    expect(uncounted(letter("# L", "(a) We act.", "(b) You pay."), "(b)", "(a)")).toBe(true);
    expect(uncounted(letter("# L", "## 1. A", "Words.", "## 4. B", "Words.", "## 5. C", "Words."), "5. C", "1. A")).toBe(true);
    const lists = letter("# L", "1. **Definitions.**", "Words mean what they say.", "2. **Exclusions.**", "Not tax.");
    expect(planMove(lists, grabAt(lists, 3)!, 1)!.uncounted).toBe(true);
    const doc = letter("# L", "(a) We act.", "(b) You pay.", "(c) It ends.");
    expect(planRemove(doc, grabAt(doc, 2)!).uncounted).toBe(true);
  });

  it("isn't mentioned while it still reads right", () => {
    const doc = letter("# L", "## Scope", "(a) We act.", "(b) You help.", "## Fees", "(a) We bill.", "(b) You pay.", "- one", "- two");
    expect(uncounted(doc, "Fees", "Scope")).toBe(false);
    expect(planRemove(doc, grabAt(doc, 6)!).uncounted).toBe(false);
    const lists = letter("# L", "## Scope", "1. One", "## Fees", "1. Two");
    expect(uncounted(lists, "Fees", "Scope")).toBe(false);
    expect(uncounted(letter("# L", "## 1. A", "Words.", "## 2. B", "Words."), "2. B", "1. A")).toBe(false);
  });
});

describe("the signature block stays whole", () => {
  const BODY = ["# Agreement", "## 1. Scope", "The Firm acts for the Client in the lease.", "## 2. Fees", "The Client pays the Firm each month.", "## 3. Governing law", "The law of New York governs this agreement."];
  const SIGNED: Record<string, string[]> = {
    "entities by their full names": [
      "IN WITNESS WHEREOF, the parties have signed this agreement on the dates written below.",
      "ACME HOLDINGS, LLC, a Delaware limited liability company",
      "By: [[signature:party_a]]",
      "Name: [[name:party_a]]",
      "BETA INDUSTRIES, INC., a New York corporation",
      "By: [[signature:party_b]]",
      "Title: Managing Director",
    ],
    "addresses under each": ["**Client**", "[[signature:client]]", "1200 Avenue of the Americas, New York, NY 10036", "**Firm**", "[[signature:firm]]", "One Very Long Building Name Plaza, 45th Floor, Suite 4500"],
    "a heading for each party": ["## Client", "[[signature:client]]", "## Firm", "[[signature:firm]]"],
    "a heading for each, under Signatures": ["## Signatures", "### Client", "**{{Client.Name}}**", "[[signature:client]]", "### Firm", "[[signature:firm]]"],
    "a heading for each company": ["## Acme Holdings", "Jane Roe", "[[signature:party_a]]", "## Beta", "John Doe", "[[signature:party_b]]"],
    "a sentence under Signatures": ["## Signatures", "The parties have signed this agreement on the dates below.", "[[signature:client]]", "[[date:client]]"],
    "any sentence under Signatures": ["## 4. Signatures", "Each of us has read this agreement and had time to ask a lawyer about it.", "[[signature:client]]"],
    "words that ask for a signature": ["Please sign below to confirm these terms.", "**Client**", "[[signature:client]]"],
    "labels in bold with a colon": ["**Client:** Jane Roe", "[[signature:client]]", "**Firm:** Okafor LLP", "[[signature:firm]]"],
    "a letter's close": ["Yours sincerely,", "Dana Okafor", "[[signature:firm]]", "If you agree, sign and return a copy of this letter.", "[[signature:client]]"],
  };
  const EXHIBITS: Record<string, string[]> = {
    nothing: [],
    "an exhibit set as big as the title": ["# Exhibit A", "The rates the Firm charges for each of its lawyers are listed here."],
    "an exhibit set as a section": ["## Exhibit A: Rates", "The rates the Firm charges for each of its lawyers are listed here.", "## Exhibit B", "The costs the Client pays are listed here."],
    "an exhibit that's signed too": ["## Exhibit A", "The Client lets the Firm ask for these records on their behalf.", "**Client**", "[[signature:client]]"],
  };

  for (const [how, signed] of Object.entries(SIGNED)) {
    for (const [then, exhibit] of Object.entries(EXHIBITS)) {
      it(`with ${how}, then ${then}`, () => {
        const doc = letter(...BODY, ...signed, ...exhibit);
        const block = doc.content.slice(BODY.length, BODY.length + signed.length);
        const text = JSON.stringify(block).slice(1, -1);
        const whole = (d: PMDoc) => JSON.stringify(d.content).includes(text);
        expect(whole(doc)).toBe(true);
        expect(titles(doc).slice(0, 3)).toEqual(["1. Scope", "2. Fees", "3. Governing law"]);
        expect(sectionsOf(doc)[2]).toMatchObject({ from: 5, to: 7 });
        expect(textEnd(doc)).toBe(7);
        for (const s of sectionsOf(doc)) {
          const grab = grabAt(doc, s.from)!;
          for (const spot of dropSpots(doc, grab)) {
            const next = rearrange(doc, planMove(doc, grab, spot)!);
            expect(whole(next), `${s.title} to ${spot}`).toBe(true);
            // Each side keeps its own sections.
            const where = next.content.findIndex((b) => JSON.stringify(b) === JSON.stringify(block[0]));
            expect(where).toBe(7);
          }
        }
        for (const add of ["You pay costs.", "## Costs\n\nYou pay them."]) {
          const { doc: next } = insertMarkup(doc, add);
          expect(whole(next)).toBe(true);
          expect(lines(next)[7]).toBe(add.split("\n\n")[0]);
        }
      });
    }
  }

  it("leaves a section its own signature wherever it goes, all headings one size", () => {
    const doc = letter("# Fee agreement", "# Arbitration", "Any dispute between us is settled by an arbitrator.", "[[signature:client]]", "# Term", "This agreement lasts until the matter closes.", "**Client**", "[[signature:client]]", "[[signature:firm]]");
    expect(sectionsOf(doc).map((s) => [s.title, s.from, s.to])).toEqual([["Arbitration", 1, 4], ["Term", 4, 6]]);
    expect(lines(move(doc, "Term", "Arbitration")!.doc).slice(1, 6)).toEqual(["# Term", "This agreement lasts until the matter closes.", "# Arbitration", "Any dispute between us is settled by an arbitrator.", "[[signature:client]]"]);
  });

  it("keeps a cover page's signatures apart from the terms after them", () => {
    const doc = letter("# Order form", "## Fees", "The fee is $500 a month.", "**Client**", "[[signature:client]]", "# Terms", "## 1. Scope", "We act for you.", "## 2. Ending", "Either of us may end it.");
    expect(dropSpots(doc, grabAt(doc, 6)!)).toEqual([10]);
    expect(textEnd(doc)).toBe(3);
  });

  it("leaves a last section what it says, however short", () => {
    const law = letter("# L", "## Term", "It lasts two years.", "## Governing law", "New York", "**Client**", "[[signature:client]]");
    expect(sectionsOf(law).at(-1)).toMatchObject({ title: "Governing law", from: 3, to: 5 });
    const bare = letter("# L", "## Term", "It lasts two years.", "## Governing law", "New York", "[[signature:client]]");
    expect(sectionsOf(bare).at(-1)).toMatchObject({ from: 3, to: 5 });
    const filled = letter("# L", "## Your consent", "You agree to it.", "## The conflict", "{{Conflict.Description}}", "[[signature:client]]", "[[name:client]]");
    expect(sectionsOf(filled).at(-1)).toMatchObject({ title: "The conflict", from: 3, to: 5 });
    // One still to be written is a section once it has a number.
    const fresh = letter("# L", "## 1. Term", "It lasts two years.", "## 2. Notices", "**Client**", "[[signature:client]]");
    expect(sectionsOf(fresh).at(-1)).toMatchObject({ title: "2. Notices", from: 3, to: 4 });
  });
});

describe("what a last section says stays the section's", () => {
  const S = ["**Client**", "[[signature:client]]", "[[date:client]]"];
  const LAST: Record<string, string[]> = {
    "a company in it": ["We also represent Harbor Holdings, LLC in an unrelated tax matter. You agree that we may go on doing so."],
    "a company at the end of it": ["The laws of New York govern this agreement between Acme Inc. and the Firm."],
    "its first word Email": ["Email counts as written notice under this agreement."],
    "its first word By": ["By written agreement, we may change these terms at any time."],
    "its first word Signed": ["Signed copies exchanged by email count as originals."],
    "something about signing": ["Our work begins once you have signed this letter and paid the retainer."],
    "counterparts": ["The parties may sign this agreement in counterparts, on different dates."],
    "a lead-in of its own": ["By signing below, you confirm that you have read this letter and agree to its terms."],
    "a lead-in after a sentence": ["You may end our representation at any time, and we may withdraw as the rules allow. Please sign below if you agree."],
    "an address": ["Notices go to:", "Acme Inc., 1200 Avenue of the Americas, New York, NY 10036"],
    "a name to fill in": ["{{Contact.Name}}"],
    "two sentences": ["We start at once.", "Our work begins once you have signed this letter and paid the retainer."],
  };
  for (const [how, last] of Object.entries(LAST)) {
    for (const [heading, title] of [["## 3. Last", "3. Last"], ["## Last", "Last"], ["**3. Last.** It says this.", "3. Last"]] as const) {
      const bold = heading.startsWith("**");
      // One that has said something already: what leads into the signatures, or names who signs, is theirs.
      if (bold && (how === "a lead-in of its own" || how === "a name to fill in")) continue;
      it(`${how}, under “${heading}”`, () => {
        const doc = letter("# L", bold ? "**2. Fees.** We bill by the hour." : "## 2. Fees", "The rate is $450 an hour.", heading, ...last, ...S);
        const section = sectionsOf(doc).find((s) => s.title === title);
        expect(section).toMatchObject({ from: 3, to: 4 + last.length });
        expect(textEnd(doc)).toBe(4 + last.length);
        expect(lines(rearrange(doc, planRemove(doc, grabAt(doc, 3)!))).slice(3)).toEqual(S);
      });
    }
  }

  it("a section that moves keeps it, and what leads into the signatures stays over them", () => {
    const doc = letter("# L", "## Fees", "We bill monthly.", "## Ending", "Either of us may end it.", "If you agree, please sign and return a copy of this letter.", ...S);
    expect(sectionsOf(doc).at(-1)).toMatchObject({ title: "Ending", to: 5 });
    expect(textEnd(letter("# L", "## Fees", "We bill monthly.", "## Acceptance", "I have read this letter and I accept its terms.", ...S))).toBe(3);
    expect(sectionsOf(letter("# L", "## Acceptance", "The Client accepts the work within ten days.", ...S))).toHaveLength(1);
  });

  const CLOSING = [
    "Please confirm your agreement by signing below and returning a copy to us.",
    "Please confirm your agreement by signing below.",
    "Please indicate your acceptance of these terms by signing below and returning a copy to us.",
    "Kindly confirm your agreement by countersigning this letter.",
    "The parties have executed this Agreement.",
    "I have read this agreement and agree to its terms.",
    "The undersigned have read and understood this agreement and agree to be bound by it.",
    "THE PARTIES HAVE READ AND UNDERSTOOD THE FOREGOING TERMS AND AGREE TO THEM.",
    "By signing below, you confirm that you have read this letter and agree to its terms.",
    "Your signature below means that you agree.",
    "To accept these terms, please sign below.",
    "Please sign in the space provided below.",
    "Please sign on the line below.",
    "Please sign two copies of this letter and return one to us.",
    "Please sign if you agree.",
    "Please sign under your name.",
    "Please countersign to confirm.",
    "Please review this letter and sign below.",
    "By signing below, you engage Reyes Law LLP on these terms.",
    "By signing this letter, you hire us on these terms.",
    "The parties have executed this Agreement effective as of May 1, 2026.",
  ];
  it.each(CLOSING)("leads into the signatures: “%s”", (line) => {
    const doc = letter("# L", "## Fees", "We bill monthly.", "## Ending", "You may end our representation at any time.", line, "Sincerely,", "**Reyes Law LLP**", "[[signature:firm]]", ...S);
    expect(sectionsOf(doc).at(-1)).toMatchObject({ title: "Ending", from: 3, to: 5 });
    expect(textEnd(doc)).toBe(5);
  });

  it.each([
    "Please do not sign anything the insurer sends you before you talk to us.",
    "Please sign any release we send you within a week.",
    "By signing this letter, you authorize us to speak with your accountant.",
    "The Client has read the lease and agrees to pay the rent.",
    "If you sign a new lease without us, our fee is still due.",
    "You have read this section and agree to our representing both of you.",
    "By signing this agreement, you agree to arbitrate any fee dispute and give up the right to a jury trial.",
    "By signing below, you agree to arbitrate any dispute under this agreement.",
    "By signing below, you waive the conflict described above.",
  ])("doesn't: “%s”", (line) => {
    const doc = letter("# L", "## Fees", "We bill monthly.", "## Ending", "You may end our representation at any time.", line, ...S);
    expect(sectionsOf(doc).at(-1)).toMatchObject({ title: "Ending", from: 3, to: 6 });
  });

  it("the addresses notices go to are the section's, whatever is under them", () => {
    const notices = ["## 2. Notices", "Notices under this agreement are in writing and sent to:", "Acme Inc., 1200 Avenue of the Americas, New York, NY 10036", "Beta LLC, 500 Boylston Street, Suite 900, Boston, MA 02116"];
    for (const signed of [
      ["IN WITNESS WHEREOF, the parties have signed this agreement.", "ACME INC., a Delaware corporation", "By: [[signature:party_a]]", "BETA LLC, a Massachusetts limited liability company", "By: [[signature:party_b]]"],
      ["Client: [[signature:client]] Date: [[date:client]]"],
      ["Jane Roe", "[[signature:client]]"],
    ]) {
      const doc = letter("# L", "## 1. Fees", "We bill monthly.", ...notices, ...signed);
      expect(sectionsOf(doc).at(-1), signed[0]).toMatchObject({ title: "2. Notices", from: 3, to: 7 });
    }
  });

  it("the one signature an agreement has is its own, whatever page comes after", () => {
    const doc = letter("# Flat fee agreement", "## The work", "We review the lease.", "## The fee", "The fee is earned as the work is done.", "**Client**", "[[signature:client]]", "[[name:client]]", "## Statement of client's rights", "You are entitled to be treated with courtesy.");
    expect(sectionsOf(doc).map((s) => [s.title, s.from, s.to])).toEqual([["The work", 1, 3], ["The fee", 3, 5], ["Statement of client's rights", 8, 10]]);
    expect(textEnd(doc)).toBe(5);
    const accepted = letter("# L", "## Fees", "We bill monthly.", "## Acknowledgment", "I have read this agreement and I agree to its terms.", "### Client", "[[signature:client]]", "### Firm", "[[signature:firm]]");
    expect(textEnd(accepted)).toBe(3);
  });

  it("lines over the first signature are the signature's: a title to fill in, a name in full", () => {
    const acme = ["**ACME, INC.**", "Name: [[text:party_a:Name]]", "Title: [[text:party_a:Title]]", "Signature: [[signature:party_a]]"];
    const doc = letter("# L", "## Fees", "We bill monthly.", ...acme, "**BETA, LLC**", "Signature: [[signature:party_b]]");
    expect(textEnd(doc)).toBe(3);
    expect(sectionsOf(doc)).toMatchObject([{ from: 1, to: 3 }]);
  });

  it("words someone else signs under don't part the signatures", () => {
    const doc = letter("# L", "## 1. Scope", "We act for you.", "## 2. Fees", "We bill monthly.", "**Client**", "[[signature:client]]", "**Firm**", "[[signature:firm]]", "If the Client does not pay, the undersigned will pay the Firm's invoices.", "**Guarantor**", "[[signature:guarantor]]");
    expect(sectionsOf(doc).at(-1)).toMatchObject({ title: "2. Fees", from: 3, to: 5 });
    expect(doc.content.map((_, i) => signingFrom(doc, i)).slice(5)).toEqual([5, 5, 5, 5, 5, 5, 5]);
    // Under a heading of their own, they're a section after the signatures.
    const headed = letter("# L", "## 1. Scope", "We act for you.", "**Client**", "[[signature:client]]", "**Firm**", "[[signature:firm]]", "## 2. Guaranty", "The undersigned will pay what the Client does not.", "**Guarantor**", "[[signature:guarantor]]");
    expect(sectionsOf(headed).map((s) => [s.title, s.from, s.to])).toEqual([["1. Scope", 1, 3], ["2. Guaranty", 7, 9]]);
  });

  it("a smaller section signed on its own keeps its signature too", () => {
    const doc = letter("# L", "## Scope", "We act for you.", "## Disputes", "### Arbitration", "Any dispute about fees goes to binding arbitration.", "[[signature:client]]", "## Ending", "Either of us may end it.", ...S);
    expect(sectionsOf(doc).map((s) => [s.title, s.from, s.to])).toEqual([["Scope", 1, 3], ["Disputes", 3, 7], ["Arbitration", 4, 7], ["Ending", 7, 9]]);
    expect(dropSpots(doc, grabAt(doc, 7)!)).toEqual([1, 3]);
    // The end isn't signed yet.
    const draft = letter("# L", "## Arbitration", "Any dispute goes to arbitration.", "[[signature:client]]", "## Ending", "Either of us may end it.");
    expect(sectionsOf(draft).map((s) => [s.from, s.to])).toEqual([[1, 4], [4, 6]]);
  });
});

describe("a letter whose sections open in bold", () => {
  const numbered = letter("# L", "**1. Scope.** We act for you.", "Only in the lease.", "**2. Fees.** We bill monthly.", "**3. Ending.** Either of us may end it.", "**Client**", "[[signature:client]]");
  const plain = letter("# L", "**Scope.** We act for you.", "**Fees.** We bill monthly.", "**Ending.** Either of us may end it.", "**Client**", "[[signature:client]]");
  const clause = markupToDoc("## Costs\n\nYou pay them as they come up.");

  it("keeps them beside a heading put among them", () => {
    for (const doc of [numbered, plain]) {
      const at = spotAfter(doc, clause.content, 1);
      const next = { ...doc, content: [...doc.content.slice(0, at), ...clause.content, ...doc.content.slice(at)] };
      expect(sectionsOf(next).map((s) => unnumbered(s.title))).toEqual(["Scope", "Costs", "Fees", "Ending"]);
      const costs = sectionsOf(next)[1]!;
      expect(costs.to - costs.from).toBe(2);
    }
  });

  it("sets a clause as it sets its own", () => {
    const next = insertDoc(plain, clause, "We act").doc;
    expect(lines(next).slice(1, 4)).toEqual(["**Scope.** We act for you.", "**Costs.** You pay them as they come up.", "**Fees.** We bill monthly."]);
    expect(titles(next)).toEqual(["Scope", "Costs", "Fees", "Ending"]);
    // Not over a list, and not in an agreement with headings.
    const list = markupToDoc("## Costs\n\n- Filing fees").content;
    expect(inStyle(plain, list)).toBe(list);
    expect(inStyle(FEE, clause.content)).toBe(clause.content);
  });

  it("doesn't take the lines at its top for sections", () => {
    const re = letter("# Engagement letter", "**Re:** Lease of 12 Main Street", "Dear Ms. Roe:", "## Scope", "**1. Services.** We act in the lease.", "**2. Limits.** Not tax.", "## Fees", "**3. Rates.** We bill monthly.", "## Ending", "Either of us may end it.");
    expect(sectionsOf(re).map((s) => [s.title, s.from, s.to])).toEqual([["Scope", 3, 6], ["1. Services", 4, 5], ["2. Limits", 5, 6], ["Fees", 6, 8], ["3. Rates", 7, 8], ["Ending", 8, 10]]);
    const top = letter("# L", "**Client:** Acme Inc.", "**Matter:** Lease of 12 Main Street", "## Scope", "We act.", "## Fees", "**Hourly rates.** We bill monthly.", "**Costs.** You pay them.", "## Ending", "It ends.");
    expect(sectionsOf(top).map((s) => [s.title, s.from, s.to])).toEqual([["Scope", 3, 5], ["Fees", 5, 8], ["Ending", 8, 10]]);
  });

  it("has short ones after a colon, once one has opened", () => {
    const doc = letter("# L", "**Re:** Your new office", "**Scope:** We represent you in the lease of your new office.", "**Fee:** {{Fee.Flat}}", "**Retainer:** $2,000, held in trust", "**Term:** One year", "**Ending:** You may end this at any time.", "**Client:** Jane Roe", "[[signature:client]]");
    expect(sectionsOf(doc).map((s) => [s.title, s.from, s.to])).toEqual([["Scope", 2, 3], ["Fee", 3, 4], ["Retainer", 4, 5], ["Term", 5, 6], ["Ending", 6, 7]]);
  });

  it("keeps a section's own labels and rates in it", () => {
    const rates = ["**Dana Reyes:** $450 an hour", "**Paralegals:** $150 an hour", "**Retainer:** $2,000"];
    const numbered = letter("# L", "**1. Scope.** We represent you in the lease.", "**2. Fees.** We bill by the hour, as follows:", ...rates, "**3. Ending.** You may end this at any time.", "[[signature:client]]");
    expect(sectionsOf(numbered).map((s) => [s.title, s.from, s.to])).toEqual([["1. Scope", 1, 2], ["2. Fees", 2, 6], ["3. Ending", 6, 7]]);
    const colons = letter("# L", "**Scope:** We represent you in the lease.", "**Fees:** We bill by the hour, as follows:", ...rates, "**Ending:** You may end this at any time.", "[[signature:client]]");
    expect(sectionsOf(colons).map((s) => [s.title, s.from, s.to])).toEqual([["Scope", 1, 2], ["Fees", 2, 6], ["Ending", 6, 7]]);
    const line = letter("# L", "**1. Fees**", "**Partner:** $450 an hour", "**Associate:** $300 an hour", "**2. Notices.** We write to you by email.", "**If to the Client:** Jane Roe, 12 Main Street", "[[signature:client]]");
    expect(sectionsOf(line).map((s) => [s.title, s.from])).toEqual([["1. Fees", 1], ["2. Notices", 4]]);
  });

  it.each(["Accepted by", "Agreed to by", "Signed by", "Signed for the Firm", "Authorized signatory", "Client name", "Responsible party", "Parent or guardian"])("never takes “%s:” over a signature for a section", (label) => {
    for (const [scope, fee] of [["**Scope.** We represent you.", "**Fee.** Our fee is $2,000."], ["**Scope:** We represent you.", "**Fee:** Our fee is $2,000."]]) {
      const doc = letter("# L", scope!, fee!, `**${label}:** Jane Roe`, "[[signature:client]]");
      expect(sectionsOf(doc).map((s) => [s.title, s.from, s.to])).toEqual([["Scope", 1, 2], ["Fee", 2, 3]]);
      expect(textEnd(doc)).toBe(3);
    }
  });

  it("keeps the addresses notices go to, under a heading in bold", () => {
    const doc = letter("# L", "**1. Fees.** We bill monthly.", "**2. Notices.** Notices under this agreement are in writing and sent to:", "Acme Inc., 1200 Avenue of the Americas, New York, NY 10036", "Beta LLC, 500 Boylston Street, Suite 900, Boston, MA 02116", "ACME INC., a Delaware corporation", "By: [[signature:party_a]]", "BETA LLC, a Massachusetts limited liability company", "By: [[signature:party_b]]");
    expect(sectionsOf(doc).at(-1)).toMatchObject({ title: "2. Notices", from: 2, to: 5 });
  });

  it("keeps a numbered section's own signature and date, while nobody has signed at the end yet", () => {
    const doc = letter("# L", "## 1. Fees", "We bill monthly.", "## 2. Arbitration", "Any dispute goes to arbitration.", "[[signature:client]]", "Date: [[date:client]]", "## 3. Ending", "You may end this at any time.");
    expect(sectionsOf(doc).map((s) => [s.title, s.from, s.to])).toEqual([["1. Fees", 1, 3], ["2. Arbitration", 3, 7], ["3. Ending", 7, 9]]);
  });

  it("has sections that open on a value to fill in", () => {
    const doc = letter("# L", "**Scope.** We represent you in the lease.", "**Fees.** {{Lawyer.Name}} will lead the matter.", "We ask for a retainer first.", "**Ending.** It ends.");
    expect(sectionsOf(doc).map((s) => [s.title, s.from, s.to])).toEqual([["Scope", 1, 2], ["Fees", 2, 4], ["Ending", 4, 5]]);
    const fee = letter("# L", "**1. Scope.** We represent you.", "**2. Fee.** {{Fee.Flat}}", "**3. Rate.** $450 an hour.");
    const plan = planRemove(fee, grabAt(fee, 1)!);
    expect(plan.uncounted).toBe(false);
    expect(lines(rearrange(fee, plan))).toEqual(["# L", "**1. Fee.** {{Fee.Flat}}", "**2. Rate.** $450 an hour."]);
    // Spector's own conflict clause, put into one.
    const conflict = markupToDoc("## Conflict of interest\n\n{{Conflict.Description}}\n\n[[checkbox:client:I consent]]");
    const next = insertDoc(doc, conflict, "We represent you").doc;
    expect(titles(next)).toEqual(["Scope", "Conflict of interest", "Fees", "Ending"]);
    expect(sectionsOf(next)[0]).toMatchObject({ from: 1, to: 2 });
  });

  it("still has them inside a heading they're numbered afresh under", () => {
    const doc = letter("# L", "**1. Parties.** Us.", "## Part A", "**1. Scope.** We act.", "**2. Fees.** We bill.", "## Part B", "**1. Ending.** It ends.");
    expect(sectionsOf(doc).find((s) => s.title === "Part A")).toMatchObject({ from: 2, to: 5 });
  });
});

describe("Spector's own starters", () => {
  const sql = readFileSync(new URL("../../../../supabase/migrations/20261224001000_agreements.sql", import.meta.url), "utf8");
  const bodies = [...sql.matchAll(/\$body\$([\s\S]*?)\$body\$/g)].map((m) => markupToDoc(m[1]!)).filter((d) => d.content[0]?.type === "heading" && d.content[0]?.attrs?.level === 1);

  it("are found", () => expect(bodies.length).toBeGreaterThan(5));

  it("keep their signatures together and last, whatever section goes where, however often", () => {
    for (const doc of bodies) {
      const name = docToMarkup({ type: "doc", content: [doc.content[0]!] });
      const end = textEnd(doc);
      const signed = JSON.stringify(doc.content.slice(end));
      expect(fieldsIn({ type: "doc", content: doc.content.slice(end) }).some((f) => f.kind === "signature"), name).toBe(true);
      expect(sectionsOf(doc).at(-1)!.to, name).toBe(end);
      const places = (d: PMDoc) => sectionsOf(d).flatMap((s) => dropSpots(d, grabAt(d, s.from)!).map((spot) => [s.from, spot] as const));
      for (const [from, spot] of places(doc)) {
        const once = rearrange(doc, planMove(doc, grabAt(doc, from)!, spot)!);
        expect(textEnd(once), `${name}: ${from} to ${spot}`).toBe(end);
        expect(JSON.stringify(once.content.slice(end))).toBe(signed);
        expect(titles(once).sort()).toEqual(titles(doc).sort());
        for (const [from2, spot2] of places(once)) {
          const twice = rearrange(once, planMove(once, grabAt(once, from2)!, spot2)!);
          expect(JSON.stringify(twice.content.slice(end)), `${name}: ${from} to ${spot}, ${from2} to ${spot2}`).toBe(signed);
        }
      }
      expect(openSpots(doc)).toContain(end);
    }
  });
});
