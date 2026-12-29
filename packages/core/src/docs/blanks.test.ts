import { describe, expect, it } from "vitest";
import { aroundBlanks, asksToFill, blanksIn, recordFieldOf, valueAt } from "./blanks";
import type { DocJSON } from "./build";

const text = (t: string, ...marks: string[]): DocJSON => ({ type: "text", text: t, ...(marks.length ? { marks: marks.map((type) => ({ type, attrs: { id: 1 } })) } : {}) });
const field = (key: string, ...marks: string[]): DocJSON => ({ type: "mergeField", attrs: { key }, ...(marks.length ? { marks: marks.map((type) => ({ type, attrs: { id: 1 } })) } : {}) });
const p = (...content: (string | DocJSON)[]): DocJSON => ({ type: "paragraph", content: content.map((c) => (typeof c === "string" ? text(c) : c)) });
const h = (t: string): DocJSON => ({ type: "heading", attrs: { level: 2 }, content: [text(t)] });
const doc = (...content: DocJSON[]): DocJSON => ({ type: "doc", content });
const asks = (...content: DocJSON[]) => blanksIn(doc(...content)).blanks.map((b) => b.asks);

describe("a document's blanks", () => {
  it("are its merge fields, what's needed, placeholders in brackets and lines, in order, with where each is", () => {
    const got = blanksIn(doc(h("Fees"), p("The rate is ", field("Fee.HourlyRate"), " an hour, and the retainer $______."), p("Work starts [NEEDED: the start date] at [INSERT ADDRESS].")));
    expect(got).toMatchObject({
      signing: 0,
      skipped: [],
      blanks: [
        { asks: "Hourly rate", key: "Fee.HourlyRate", under: "Fees", places: [{ block: 1, start: 12, size: 1, shows: "[Hourly rate]", before: "The rate is ", after: " an hour, and the retainer $______." }] },
        { asks: "", places: [{ block: 1, start: 41, size: 6, shows: "______", before: "The rate is [Hourly rate] an hour, and the retainer $", after: "." }] },
        { asks: "the start date", places: [{ block: 2, start: 12, size: 24, shows: "[NEEDED: the start date]" }] },
        { asks: "ADDRESS", places: [{ block: 2 }] },
      ],
    });
  });

  it("are one where the same thing is asked for again, and two lines are two", () => {
    const got = blanksIn(doc(p("Pay ", field("Fee.Retainer"), " now."), p("The ", field("Fee.Retainer"), " is kept in trust."), p("[Closing Date]"), p("By the [closing date]."), p("$____ and $____"))).blanks;
    expect(got.map((b) => [b.asks, b.places.length])).toEqual([["Retainer", 2], ["Closing Date", 1], ["", 1], ["", 1]]);
  });

  it("aren't brackets that say something else", () => {
    for (const t of [
      "“[T]he parties agree[d]” to it.", "He said so [sic].", "[Emphasis added.]", "[Signature page follows]", "[Reserved]", "[Intentionally left blank]", "[Exhibit A]", "See note [12].", "Tick one: [ ] or [x].",
      "“The [Landlord] may enter.”", "[This paragraph applies only where there is a guarantor.]", "[and its affiliates]", "Section 2 [Rent]4", "arr[Index]",
    ])
      expect(asks(p(t)), t).toEqual([]);
    for (const [t, what] of [["Dated [DATE].", "DATE"], ["To [Name of tenant]:", "Name of tenant"], ["A fee of [●].", ""], ["A fee of [___].", ""], ["Due [insert the due date].", "due date"], ["Rent of [amount] a month.", "amount"]] as const) expect(asks(p(t)), t).toEqual([what]);
  });

  it("leave what's for whoever signs, and say how many", () => {
    const signed = doc(
      p("By: ____________"), p("Name: ____________"), p("Title: __________"), p("Date: ________"), p("____________________"), p("Its: ______"), p("Client's initials: ____"),
      p("Signed this ____ day of __________, 20__."), p("[Client signature]"), p("[NEEDED: the witness's signature]"), p("[Date signed]"),
    );
    expect(blanksIn(signed)).toMatchObject({ blanks: [] });
    expect(blanksIn(signed).signing).toBe(12);
    expect(asks(p("[the date by which Tenant must leave]"))).toEqual(["the date by which Tenant must leave"]);
    // A blank in a sentence is one, whatever word it's by.
    expect(asks(p("The rent is due by ____ each month."), p("The closing date: ________ or sooner."))).toEqual(["", ""]);
  });

  it("aren't in what's only suggested, quoted, code or a footnote, and it says where some weren't gone through", () => {
    const note: DocJSON = { type: "footnote", content: [text("See [NEEDED: the case].")] };
    const got = blanksIn(doc(p("A ", text("[Rate]", "insertion"), " and ", field("Fee.Flat", "deletion"), "."), { type: "blockquote", content: [p("[Name]")] }, { type: "codeBlock", content: [text("[Name]")] }, p("Text", note, ".")));
    expect(got).toEqual({ blanks: [], signing: 0, skipped: ["suggested", "footnotes"] });
  });

  it("have their place where the editor has it, after a chip and a footnote", () => {
    const note: DocJSON = { type: "footnote", content: [text("A note.")] };
    const [blank] = blanksIn(doc(p("Ab", note, field("Client.Name"), " [Rate]"))).blanks.slice(-1);
    // "Ab", a footnote of 9, a field of 1 and a space.
    expect(blank).toMatchObject({ asks: "Rate", places: [{ start: 13, size: 6 }] });
  });
});

describe("a value where it goes in", () => {
  it.each([
    ["$5,000.00", "a retainer of $", " now", "5,000.00"],
    ["$5,000.00", "a retainer of ", " now", "$5,000.00"],
    ["thirty (30) days", "within ", " days", "thirty (30)"],
    ["30 days", "within ", " business days", "30 days"],
    ["33 1/3%", "a fee of ", "% of", "33 1/3"],
    ["$450 per hour", "at ", " per hour", "$450"],
    ["Bellhaven Marine Supply Inc.", "with ", ".", "Bellhaven Marine Supply Inc."],
    ["June 5, 2027.", "on ", ".", "June 5, 2027"],
    ["88  Harbor\nStreet", "at ", "", "88 Harbor Street"],
    ["$14,200 a month", "rent of $", " per month during", "14,200"],
    ["$14,200 per month", "rent of ", "/month", "$14,200"],
    ["$450 hourly", "at ", " an hour", "$450"],
    ["$14,200 a month", "the rent, ", ", is due", "$14,200 a month"],
  ])("%s after “%s” and before “%s”", (value, before, after, goes) => expect(valueAt(value, { before, after })).toBe(goes));
});

describe("asking for it in one's own words", () => {
  it.each(["Fill in the blanks", "fill in the blanks from the client's file", "Please complete the merge fields.", "Can you fill out the fields using our records?", "smart fill"])("%s", (asked) => expect(asksToFill(asked)).toBe(true));
  it.each(["What are the blanks?", "Fill in the rate with $500", "Fill in the blanks with lorem ipsum", "Draft a letter and fill in the blanks after you have read what the other side sent us last week"])("not %s", (asked) => expect(asksToFill(asked)).toBe(false));
});

describe("what fills a blank without a model", () => {
  it("is the client's and the matter's own page, for a merge field and for a blank called the same", () => {
    expect(recordFieldOf({ key: "Matter.Number", asks: "Matter number" })).toBe("Matter.Number");
    expect(recordFieldOf({ asks: "client name" })).toBe("Client.Name");
    expect(recordFieldOf({ key: "Agreement.Date", asks: "Date" })).toBe("Agreement.Date");
  });

  it("isn't a date only the text can tell, a field the record doesn't have, or a longer name", () => {
    for (const blank of [{ asks: "Date" }, { key: "Fee.HourlyRate", asks: "Hourly rate" }, { asks: "Client name and title" }, { asks: "" }]) expect(recordFieldOf(blank)).toBeNull();
  });
});

it("reads long records by what the blanks ask for and the words around them, each once", () => {
  const { blanks } = blanksIn({ type: "doc", content: [p("Our time is billed at $____ per hour."), p("The [Hourly rate] is billed monthly.")] });
  expect(aroundBlanks(blanks)).toBe("our time is billed at per hour hourly rate the monthly");
});
