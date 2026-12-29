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
        { asks: "Hourly rate", key: "Fee.HourlyRate", places: [{ block: 1, start: 12, size: 1, shows: "[Hourly rate]", under: "Fees", before: "The rate is ", after: " an hour, and the retainer $______." }] },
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
    for (const [t, what] of [["Due [DATE].", "DATE"], ["To [Name of tenant]:", "Name of tenant"], ["A fee of [●].", ""], ["A fee of [___].", ""], ["Due [insert the due date].", "due date"], ["Rent of [amount] a month.", "amount"]] as const) expect(asks(p(t)), t).toEqual([what]);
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
    expect(asks(p("The rent is due by ____ each month."), p("The closing date: ________ or sooner."), p("Under this lease, rent is $____."), p("Rent is due on the first day of ____ each year."))).toEqual(["", "", "", ""]);
  });

  it.each([
    "TENANT: ____", "Landlord: ____   Tenant: ____", "Guarantor ____", "Accepted by: ____", "Agreed to by ____", "Authorized Representative: ____", "For the Company: ____", "____ John Smith", "____, Tenant",
    "TENANT:\n____\nJohn Smith", "Sincerely,\n\n____\nDana Okafor\nAttorney for the client", "Executed on ____, 2027", "Date of execution: ____", "Dated as of ____", "Dated December ____, 20____",
    "On ____ before me, ____, personally appeared ____", "This was acknowledged before me on ____ by ____", "Subscribed and sworn to before me by ____", "Before me, ____, a Notary Public", "My commission expires: ____",
    "Name: ____, Title: ____", "By: [●]  Name: [●]  Date: [●]", "_____ (initial) I have read this and agree to every word of it", "Tenant's initials: ____ Landlord's initials: ____ to the pet policy that is attached",
    "[Date of Signing]", "[Date of Execution]", "[Execution Date]", "[Name of Authorized Signer]",
  ])("leave what a signer or a notary writes: %s", (line) => expect(asks(p(line))).toEqual([]));

  it("leave a merge field somebody signs or dates by, and a whole signature block, but not the name printed in a sentence", () => {
    for (const line of [["Date signed: ", field("Agreement.Date")], ["Signed this ", field("Agreement.Date")], ["Signature: ", field("Client.Name")], ["By: ", field("Lawyer.Name")], [field("Client.Signature")], [field("Client.Initials")]]) expect(asks(p(...line)), JSON.stringify(line)).toEqual([]);
    expect(asks(p("By: ____"), p("Name: [Name]"), p("Title: [Title]"), p("Date: [Date]"))).toEqual([]);
    expect(asks(p("IN WITNESS WHEREOF, the parties have agreed."), p("Tenant"), p("[Name]"), p("Date: ", field("Agreement.Date")), h("Exhibit"), p("Name: [Name]"))).toEqual(["Name"]);
    expect(asks(p("Sincerely,"), p(field("Lawyer.Name")))).toEqual(["Responsible lawyer"]);
    expect(asks(p("This is between [Name of tenant] and ", field("Client.Name"), "."))).toEqual(["Name of tenant", "Client name"]);
  });

  it("are a line of their own for each party or payment, and one where the words say which", () => {
    const got = blanksIn(doc(h("Landlord"), p("Name: [Name], of [Address]"), h("Tenant"), p("Name: [Name], of [Address]"), p("A retainer of $[Amount] is due on [Date], and a deposit of $[Amount] on [Date].")));
    expect(got.blanks.map((b) => [b.asks, b.places.length, b.places[0]!.under])).toEqual([
      ["Name", 1, "Landlord"], ["Address", 1, "Landlord"], ["Name", 1, "Tenant"], ["Address", 1, "Tenant"], ["Amount", 1, "Tenant"], ["Date", 1, "Tenant"], ["Amount", 1, "Tenant"], ["Date", 1, "Tenant"],
    ]);
  });

  it("say what their row and column are in a table, and aren't taken for a signer's there", () => {
    const cell = (t: string): DocJSON => ({ type: "tableCell", content: [p(...(t ? [t] : []))] });
    const row = (...cells: string[]): DocJSON => ({ type: "tableRow", content: cells.map(cell) });
    const table = (...rows: DocJSON[]) => doc({ type: "table", content: rows });
    expect(blanksIn(table(row("Who", "Hourly rate"), row("Partner", "$____"), row("Associate", "$____"))).blanks.map((b) => b.places[0]!.row)).toEqual(["Partner, Hourly rate", "Associate, Hourly rate"]);
    expect(blanksIn(table(row("Retainer", "________")))).toMatchObject({ signing: 0, blanks: [{ places: [{ row: "Retainer" }] }] });
    expect(blanksIn(table(row("By:", "________"), row("Name:", "[Name]"), row("Date:", "[Date]")))).toMatchObject({ signing: 3, blanks: [] });
  });

  it("aren't words to choose from, a box to tick, or the dots of a table of contents, and a number in parts is one", () => {
    for (const t of ["[Tenant/Landlord]", "[Landlord or Tenant]", "[His/Her]", "[Yes/No]", "[If applicable]", "[Optional: Guaranty]", "[Alternative A]", "[Note to Draft: confirm]", "[Not Used]", "[Table of Contents]", "____ Yes ____ No", "1. Definitions ______ 3"]) expect(asks(p(t)), t).toEqual([]);
    expect(asks(p("The client's social security number is ___-__-____ and her phone is (___) ___-____ today."))).toEqual(["", ""]);
    expect(asks(p('A 5" pipe for [Name of tenant].'))).toEqual(["Name of tenant"]);
  });

  it("aren't in what's only suggested, quoted, code or a footnote, and it says where some weren't gone through", () => {
    const note: DocJSON = { type: "footnote", content: [text("See [NEEDED: the case].")] };
    const got = blanksIn(doc(p("A ", text("[Rate]", "insertion"), " and ", field("Fee.Flat", "deletion"), "."), { type: "blockquote", content: [p("[Name]")] }, { type: "codeBlock", content: [text("[Name]")] }, p("Text", note, ".")));
    expect(got).toEqual({ blanks: [], signing: 0, skipped: ["suggested", "footnotes"] });
    expect(blanksIn(doc({ type: "blockquote", content: [p(field("Client.Name"))] })).skipped).toEqual(["quoted"]);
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
    ["30 days", "within ", " business days", null],
    ["33 1/3%", "a fee of ", "% of", "33 1/3"],
    ["$450 per hour", "at ", " per hour", "$450"],
    ["Bellhaven Marine Supply Inc.", "with ", ".", "Bellhaven Marine Supply Inc."],
    ["June 5, 2027.", "on ", ".", "June 5, 2027"],
    ["88  Harbor\nStreet", "at ", "", "88 Harbor Street"],
    ["$14,200 a month", "rent of $", " per month during", "14,200"],
    ["$14,200 per month", "rent of ", "/month", "$14,200"],
    ["$450 hourly", "at ", " an hour", "$450"],
    ["$14,200 a month", "the rent, ", ", is due", "$14,200 a month"],
    // The figure of an amount in words, and the cents that are printed already.
    ["Fourteen Thousand Two Hundred Dollars ($14,200.00) per month", "rent of $", " per month", "14,200.00"],
    ["Five Thousand Dollars ($5,000.00)", "retainer of $", ".", "5,000.00"],
    ["$14,200.00 a month", "rent of $", ".00 per month", "14,200"],
    ["$14,200.50", "rent of $", ".00", null],
    ["$450 per hour", "billed at $", ".", "450 per hour"],
    ["CA$5,000", "a retainer of $", "", null],
    ["$12,000 a year", "rent of $", " per month", null],
    ["$12,000 a year", "rent of ", " per month", null],
    ["$5,000", "a deposit of ", " dollars", "5,000"],
    ["30 days", "a ", "-day period", "30"],
    ["30 days", "after ", " months", null],
    ["10 business days", "within ", " days", null],
    ["thirty (30) days", "within ", " (____) days", null],
    ["thirty (30) days", "within thirty (", ") days", "thirty (30) days"],
    ["40%", "a fee of ", " percent", "40"],
    ["33 1/3 percent", "a fee of ", "%", "33 1/3"],
    ["January 8, 2027", "on ", ", 2027", "January 8"],
    ["January 8, 2027", "on ", ", 2028", null],
    ["January 8, 2027", "on ", ", 20__", null],
    ["9:00 AM", "at ", " a.m.", "9:00"],
    ["9:00 AM", "at ", " p.m.", null],
    ["9:00 AM", "at ", " o'clock", null],
    ["Bellhaven", "the ", "th day", null],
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
