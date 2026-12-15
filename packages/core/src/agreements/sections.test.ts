import { describe, expect, it } from "vitest";
import { docToMarkup, markupToDoc, type PMDoc } from "./markup";
import { dropSpots, grabAt, isSigning, nextSpot, planMove, planRemove, rearrange, sectionsNamed, sectionsOf, spotAfter, textEnd, unnumbered } from "./sections";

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
    expect(named("Costs")).toEqual(["2. Costs and fees"]);
    expect(named("Section 2. Costs and fees")).toEqual(["2. Costs and fees"]);
    expect(named("Notices")).toEqual([]);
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
    expect(doc.content.map((_, i) => isSigning(doc, i))).toEqual([false, false, false, true, true, false, false]);
    const headed = letter("# L", "## Fees", "We bill monthly.", "## Signatures", "**Client**", "[[signature:client]]");
    expect(textEnd(headed)).toBe(3);
    expect(headed.content.map((_, i) => isSigning(headed, i))).toEqual([false, false, false, true, true, true]);
  });

  it("leaves a blank page with something to write on", () => {
    const only = letter("Just this.");
    expect(rearrange(only, planRemove(only, grabAt(only, 0)!)).content).toEqual([{ type: "paragraph" }]);
  });
});
