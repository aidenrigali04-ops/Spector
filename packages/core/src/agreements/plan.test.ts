import { describe, expect, it } from "vitest";
import { markupToDoc } from "./markup";
import { askedFor, blanksToAnswer, leftUnsaid, namesNotIn, placeOfWords, planSection, templateParts, wholeFigure, wordsAt } from "./plan";

const LETTER = markupToDoc(
  [
    "# Engagement letter",
    "Dear {{Contact.Name}}:",
    "## Fees",
    "We bill {{Fee.HourlyRate}} an hour.",
    "### Retainer",
    "A retainer of {{Fee.Retainer}}.",
    "## Ending the engagement",
    "You may end it at any time.",
    "**Client**",
    "[[signature:client]]",
    "[[date:client]]",
  ].join("\n\n"),
);

describe("a template to plan from", () => {
  it("is its sections, each with its own text and none of its signatures", () => {
    expect(templateParts(LETTER)).toEqual([
      { title: "", text: "Dear [Contact name]:" },
      { title: "Fees", text: "We bill [Hourly rate] an hour." },
      { title: "Retainer", text: "A retainer of [Retainer]." },
      { title: "Ending the engagement", text: "You may end it at any time." },
    ]);
    expect(templateParts(markupToDoc("Just a line."))).toEqual([{ title: "", text: "Just a line." }]);
  });

  it("reads what a section that opens in bold says beside its heading", () => {
    const letter = markupToDoc("Dear Jordan:\n\n**Work.** We review the lease.\n\n**Invoices.** Each is due within 30 days.\n\n**Ending.** Either side may end this.");
    expect(templateParts(letter).at(2)).toEqual({ title: "Invoices", text: "Invoices. Each is due within 30 days." });
    expect(planSection(letter, "Invoices")).toEqual({ from: 2, to: 3, says: { from: 2, to: 3 } });
  });

  it("asks only for the blanks its record doesn't fill", () => {
    expect(blanksToAnswer(LETTER)).toEqual([
      { key: "Fee.HourlyRate", label: "Hourly rate" },
      { key: "Fee.Retainer", label: "Retainer" },
    ]);
  });

  it("has a section where the draft has one of that name, and only one", () => {
    const at = (title: string) => planSection(LETTER, title);
    expect(at("Ending the engagement")).toEqual({ from: 6, to: 8, says: { from: 7, to: 8 } });
    // With the smaller one in it.
    expect(at("Fees")).toEqual({ from: 2, to: 6, says: { from: 3, to: 4 } });
    expect(at("")).toMatchObject({ from: 1, to: 2 });
    expect(at("Costs")).toBeNull();
    expect(planSection(markupToDoc("# Letter\n\n## Fees\n\nOne.\n\n## Fees\n\nTwo."), "Fees")).toBeNull();
  });
});

describe("words of the request", () => {
  const says = "Hourly at $350, with a “late fee”  of 1% a month. Fees of 1% again, for Hale's lease.";
  const at = (words: string, taken = [] as { from: number; to: number }[]) => {
    const s = placeOfWords(says, words, taken);
    return s && says.slice(s.from, s.to);
  };
  it("are found whatever their capitals, spaces and quotes, as whole words only", () => {
    expect(at('a "Late Fee" of 1% A MONTH.')).toBe("a “late fee”  of 1% a month");
    expect(at("hour")).toBeNull();
    expect(at("$350,")).toBe("$350");
    expect(at("35")).toBeNull();
    expect(at("  ")).toBeNull();
    expect(at("a retainer")).toBeNull();
  });

  it("are never a piece of another figure", () => {
    const of = (request: string, words: string) => {
      const s = placeOfWords(request, words);
      return s && request.slice(s.from, s.to + 6);
    };
    expect(of("A $3,000 penalty, for 3 years", "3")).toBe("3 years");
    expect(of("A fee of 1.5% after 5 days", "5")).toBe("5 days");
    expect(of("A fee of 1.5%", "1")).toBeNull();
  });

  it("are the next place that has them when the first is taken", () => {
    const first = placeOfWords(says, "1%")!;
    expect(placeOfWords(says, "1%", [first])!.from).toBeGreaterThan(first.to);
  });

  it("are a value as it was typed", () => {
    const value = (request: string, words: string) => wordsAt(request, wholeFigure(request, placeOfWords(request, words)!));
    expect(value("Hourly at $350, please", "350")).toBe("$350");
    expect(value("a third (33.3%) of it", "33.3")).toBe("33.3%");
    expect(value("a retainer of $5,000.", "$5,000")).toBe("$5,000");
    expect(value("a $5k retainer", "$5k")).toBe("$5k");
    expect(value("up to $2 million in all", "$2")).toBe("$2 million");
    // What it's for each of is the template's to say, beside its blank.
    expect(value("at $350/hr", "$350")).toBe("$350");
    expect(value("a 3-year NDA", "3")).toBe("3");
    expect(value("for the Bellhaven  contract dispute.", "the bellhaven contract dispute")).toBe("the Bellhaven contract dispute");
  });
});

describe("what the plan leaves out", () => {
  const left = (request: string, parts: string[], others: string[] = [], known: string[] = []) => {
    const of = (all: string[]) => all.map((w) => placeOfWords(request, w)!);
    const got = leftUnsaid(request, of(parts), of(others), known);
    return { words: got.parts.map((s) => request.slice(s.from, s.to).trim()), unplaced: got.unplaced };
  };

  it("is nothing when every thing asked for has its place", () => {
    expect(left("Please draft an engagement letter for Marcus Hale. Hourly at $350, and a late fee of 1%.", ["late fee of 1%"], ["engagement letter", "Hourly at $350"], ["Marcus Hale"])).toEqual({ words: ["late fee of 1%"], unplaced: [] });
  });

  it("is said in their words, a thing at a time", () => {
    expect(left("An engagement letter. No arbitration, and he pays within 15 days", [], ["engagement letter"]).unplaced).toEqual(["No arbitration", "he pays within 15 days"]);
    expect(left("A flat fee agreement without travel costs", [], ["flat fee agreement"]).unplaced).toEqual(["without travel costs"]);
    // A figure alone says something, and a comma inside one doesn't end it.
    expect(left("A letter, 5,000", [], []).unplaced).toEqual(["5,000"]);
  });

  it("isn't hidden by one word of a name, only by the name", () => {
    const names = ["Harbor lease indemnity dispute", "Marcus Hale"];
    expect(left("A letter for the harbor lease. Add indemnity", [], [], names).unplaced).toEqual(["Add indemnity"]);
    expect(left("A letter for Marcus, for Hale's agreement", [], [], names).unplaced).toEqual([]);
  });

  it("goes with the row it's a part of", () => {
    expect(left("Add a late fee of 1% a month on anything overdue; that's all", ["late fee of 1%"])).toMatchObject({ words: ["late fee of 1% a month on anything overdue"], unplaced: [] });
    expect(left("If it ends early, unused hours are refunded", ["refunded"]).words).toEqual(["unused hours are refunded"]);
  });
});

describe("a name or a place that a section doesn't have", () => {
  const CALIFORNIA = "Governing law. The laws of the State of California govern this agreement, and the courts of Marin County hear any dispute.";
  const lacks = (words: string, known: string[] = [], text = CALIFORNIA) => namesNotIn(words, { from: 0, to: words.length }, text, known);

  it("is another state, however it's typed", () => {
    expect(lacks("governed by Oregon law")).toEqual(["Oregon"]);
    expect(lacks("governed by oregon law")).toEqual(["oregon"]);
    expect(lacks("new york law applies")).toEqual(["new york"]);
    expect(lacks("Texas law applies")).toEqual(["Texas"]);
    expect(lacks("governed by california law")).toEqual([]);
  });

  it("is another county, court or body", () => {
    expect(lacks("disputes go to Multnomah County")).toEqual(["Multnomah"]);
    expect(lacks("Multnomah County hears disputes")).toEqual(["Multnomah"]);
    expect(lacks("heard in the Superior Court of Marin County")).toEqual(["Superior"]);
    expect(lacks("JAMS decides any dispute")).toEqual(["JAMS"]);
    expect(lacks("disputes go to Marin County")).toEqual([]);
  });

  it("isn't the word a sentence opens with, a term of the agreement or a month", () => {
    expect(lacks("Disputes are heard there")).toEqual([]);
    expect(lacks("the Client pays the Retainer in January")).toEqual([]);
  });

  it("isn't whose it is, though a state in a person's name is still a state", () => {
    expect(lacks("Marcus Hale pays Hale's invoices", ["Marcus Hale"])).toEqual([]);
    expect(lacks("what Oregon Supply Co. owes", ["Oregon Supply Co."])).toEqual([]);
    expect(lacks("governed by Georgia law", ["Georgia Pike"])).toEqual(["Georgia"]);
  });
});

it("is asked for in the lawyer's words, under its name", () => {
  expect(askedFor({ name: "Late fees", words: ["a late fee of 1%", "on anything overdue"], covers: "" })).toBe("Late fees: a late fee of 1%; on anything overdue");
  expect(askedFor({ name: "Term", words: [], covers: "How long it lasts." })).toBe("Term: How long it lasts.");
  expect(askedFor({ name: "Term", words: [], covers: "" })).toBe("Term");
  expect(askedFor({ name: "Invoices", words: ["invoices are due in 15 days"], covers: "" })).toBe("invoices are due in 15 days");
  // Their own words are never cut to make room for its name.
  const long = "an indemnity ".repeat(153).trim();
  expect(askedFor({ name: "Indemnification", words: [long], covers: "" })).toBe(long);
});
