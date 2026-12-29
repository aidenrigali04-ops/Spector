import type { AiRecord } from "@spector/core";
import { aroundFigures, passagesOf, type DocJSON, type RecordValue } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { comparePairs, type RawPairs } from "./record-check";
import { sameValue, wholeIn } from "./same-value";

const p = (text: string): DocJSON => ({ type: "paragraph", content: [{ type: "text", text }] });
const doc = (...content: DocJSON[]) => passagesOf({ type: "doc", content });

describe("whether a document and a record say the same", () => {
  const cases: [RecordValue, string, string, boolean | null][] = [
    // Amounts, however each is written.
    ["amount", "$14,800 per month", "monthly rent of $14,800.00", true],
    ["amount", "Fourteen Thousand Eight Hundred Dollars ($14,800)", "$14,800.00", true],
    ["amount", "Fourteen Thousand Eight Hundred and 00/100 Dollars", "$14,800", true],
    ["amount", "$14,800", "$15,200", false],
    ["amount", "$1.5 million", "$1,500,000.00", true],
    ["amount", "$1,500 within ten days", "Total: $1,500.00", true],
    ["amount", "thirty (30) days", "30 days", true],
    ["amount", "sixty (60) days' written notice", "thirty days", false],
    ["amount", "ten (10) business days", "10 days", false],
    ["amount", "two years", "24 months", true],
    ["amount", "five percent (5%)", "5%", true],
    ["amount", "30 days after the first notice", "thirty (30) days", true],
    ["amount", "Net 30", "30 days", true],
    // Not the same kind of thing, or two of them: nothing is said.
    ["amount", "thirty days", "one month", null],
    ["amount", "$500", "5%", null],
    ["amount", "Five Thousand Dollars ($6,000)", "$5,000", null],
    ["amount", "the deposit", "$5,000", null],
    // Dates.
    ["date", "June 5, 2027", "Due: June 5, 2027", true],
    ["date", "the 5th day of June, 2027", "2027-06-05", true],
    ["date", "June 5, 2027", "June 6, 2027", false],
    ["date", "June 5, 2027", "June 5, 2028", false],
    ["date", "June 5", "June 5, 2027", true],
    ["date", "July 5", "June 5, 2027", false],
    ["date", "May 1, 2026 to April 30, 2027", "May 1, 2026", null],
    ["date", "thirty days after closing", "June 5, 2027", null],
    // Times of day.
    ["time", "10:00 a.m.", "February 9, 2027, 10:00 AM", true],
    ["time", "2 p.m.", "2:00 PM", true],
    ["time", "2:30 p.m.", "2:00 PM", false],
    ["time", "noon", "12:00 PM", true],
    ["time", "12:15 a.m.", "12:15 PM", false],
    ["time", "in the morning", "9:00 AM", null],
    // Names.
    ["name", "Bellhaven Marine Supply, Inc.", "Bellhaven Marine Supply Incorporated", true],
    ["name", "BELLHAVEN MARINE SUPPLY", "Bellhaven Marine Supply Inc.", true],
    ["name", "Harbor Point LLC", "Harbor Point, L.L.C.", true],
    ["name", "Harbor Point LLC", "Harbor Point Inc.", false],
    ["name", "Harbor Point LLC", "Harbour Point LLC", false],
    ["name", "Smith & Rowe LLP", "Smith and Rowe, LLP", true],
    ["name", "Ms. Dana Whitfield", "Dana M. Whitfield", true],
    ["name", "D. W. Whitfield", "Dana W. Whitfield", true],
    ["name", "Dana Whitfeild", "Dana Whitfield", false],
    ["name", "José Peña", "Jose Pena", true],
    ["name", "Bellhaven's", "Bellhaven", true],
    ["name", "the", "Bellhaven", null],
  ];
  it.each(cases)("%s: %s | %s", (kind, words, says, same) => {
    expect(sameValue(kind, words, says)).toBe(same);
    expect(sameValue(kind, says, words)).toBe(same);
  });
});

describe("a value copied from a text", () => {
  const cases: [RecordValue, string, string, string | null][] = [
    // Part of another value isn't one.
    ["amount", "Rent is $14,800 a month.", "4,800", null],
    ["amount", "Rent is $14,800 a month.", "$14", null],
    ["amount", "Rent is $14,800.50 a month.", "$14,800", null],
    ["amount", "Rent is $14,800.", "$14,800", "$14,800"],
    ["date", "It ends June 15, 2027.", "5, 2027", null],
    ["name", "Marianne Cole signed.", "Mari", null],
    ["name", "Marianne Cole signed for Ann Cole.", "Ann Cole", "Ann Cole"],
    // One that stops short is read to its end.
    ["date", "It ends June 5, 2027.", "June 5", "June 5, 2027"],
    ["date", "It ends June 5.", "June 5", "June 5"],
    ["amount", "A price of $5 million.", "$5", "$5 million"],
    ["amount", "Within ten business days of it.", "ten", "ten business days"],
    ["amount", "Within thirty (30) days of it.", "thirty", "thirty (30) days"],
    ["amount", "Interest at 5% a year.", "5", "5%"],
    ["time", "At 10:00 a.m. sharp.", "10:00", "10:00 a.m."],
    ["name", "Harbor Point, LLC and others.", "Harbor Point", "Harbor Point, LLC"],
    ["name", "Harbor Point Company Store.", "Harbor Point", "Harbor Point Company"],
    ["name", "Harbor Point is a tenant.", "Harbor Point", "Harbor Point"],
    ["amount", "Rent.", "$5", null],
  ];
  it.each(cases)("%s in %s: %s", (kind, text, words, whole) => expect(wholeIn(text, words, kind)).toBe(whole));
});

const LEASE = doc(
  p("This lease is between Harbor Point LLC and Bellhaven Marine Supply Inc."),
  p("Tenant shall pay rent of $14,800 per month, starting June 5, 2027."),
  p("The deposit is $18,000."),
);
const record = (kind: AiRecord["kind"], title: string, text: string): AiRecord => ({ kind, title, of: "Matter 2027-0001 Lease", href: `/x/${title}`, text });
const RECORDS = [
  record("agreement", "Letter of intent", "Value: $15,200.00.\nRent is $15,200 a month from June 5, 2027. The deposit is $18,000."),
  record("client", "Bellhaven Marine Supply LLC", "Kind: organization."),
  record("fact", "Deposit", "Deposit: $18,000"),
];
const pair = (over: Partial<RawPairs["pairs"][number]>): RawPairs["pairs"][number] => ({ kind: "amount", about: "The monthly rent", passage: 1, words: "$14,800 per month", record: 3, says: "$15,200 a month", ...over });
const compared = (...pairs: RawPairs["pairs"]) => comparePairs({ pairs }, LEASE, RECORDS);

describe("a document against the records", () => {
  it("puts what differs apart from what's the same, each with both places", () => {
    const got = compared(
      pair({ kind: "amount", about: "The deposit", passage: 2, words: "$18,000", record: 5, says: "$18,000" }),
      pair({}),
      pair({ kind: "date", about: "When the rent starts", words: "June 5, 2027", says: "June 5, 2027" }),
      pair({ kind: "name", about: "The tenant", passage: 0, words: "Bellhaven Marine Supply Inc.", record: 4, says: "Bellhaven Marine Supply LLC" }),
    );
    expect(got).toMatchObject({
      status: "compared",
      differ: [
        { about: "The tenant", words: "Bellhaven Marine Supply Inc.", says: "Bellhaven Marine Supply LLC", record: { kind: "client" }, same: [] },
        { about: "The monthly rent", words: "$14,800 per month", says: "$15,200 a month", from: { index: 1 }, record: { title: "Letter of intent", href: "/x/Letter of intent" }, same: [] },
      ],
      agree: [{ about: "When the rent starts" }, { about: "The deposit", record: { title: "Deposit" } }],
    });
    expect(JSON.stringify(got)).not.toContain("alike");
  });

  it("names the records that do say what the document says", () => {
    const got = compared(pair({ about: "The deposit", passage: 2, words: "$18,000", record: 5, says: "$18,000" }), pair({ about: "The deposit", passage: 2, words: "$18,000", record: 3, says: "$15,200 a month" }));
    expect(got).toMatchObject({ differ: [{ same: [{ title: "Deposit" }] }] });
  });

  it("drops what isn't where it's said to be, and what can't be compared", () => {
    const wrong = [
      pair({ words: "$14,900 per month" }),
      pair({ passage: 2 }),
      pair({ says: "$15,300 a month" }),
      pair({ record: 9 }),
      pair({ record: 1, says: "$14,800 per month" }),
      pair({ passage: 3, words: "$15,200" }),
      pair({ kind: "date" }),
    ];
    for (const one of wrong) expect(compared(one)).toEqual({ status: "unmatched" });
    expect(compared()).toEqual({ status: "unmatched" });
    // The same words against the same record, once.
    expect(compared(pair({}), pair({}))).toMatchObject({ differ: [{}], agree: [] });
  });

  it("compares what's only suggested apart from what the document says", () => {
    const run = (text: string, change?: "insertion" | "deletion"): DocJSON => ({ type: "text", text, ...(change ? { marks: [{ type: change, attrs: { id: 1 } }] } : {}) });
    const passages = doc({ type: "paragraph", content: [run("Rent is "), run("$14,800", "deletion"), run("$15,200", "insertion"), run(" a month.")] });
    const [stands, would] = ["$14,800", "<ins>$15,200</ins>"].map((words) => pair({ passage: 0, words, record: 1, says: "$15,200 a month" }));
    expect(comparePairs({ pairs: [stands!, would!] }, passages, RECORDS)).toMatchObject({
      differ: [{ words: "$14,800", same: [] }],
      agree: [{ words: "$15,200", suggested: true }],
    });
    // The two run together in the text, and are never one value.
    expect(comparePairs({ pairs: [{ ...stands!, words: "$14,800$15,200" }] }, passages, RECORDS)).toEqual({ status: "unmatched" });
  });

  it("doesn't call a date the same when a copy left its year out", () => {
    const passages = doc(p("The lease starts June 5, 2026."));
    expect(comparePairs({ pairs: [pair({ kind: "date", passage: 0, words: "June 5", record: 1, says: "June 5" })] }, passages, RECORDS)).toMatchObject({ differ: [{ words: "June 5, 2026", says: "June 5, 2027" }] });
  });

  it("doesn't repeat a figure or a name the model puts in its own words for it", () => {
    expect(compared(pair({ about: "The $99,000 rent." }))).toMatchObject({ differ: [{ about: "An amount" }] });
    expect(compared(pair({ about: "The monthly rent." }))).toMatchObject({ differ: [{ about: "The monthly rent" }] });
  });
});

describe("what a long agreement is read by", () => {
  it("is the words around the document's figures", () => {
    const words = aroundFigures(LEASE).split(" ");
    expect(words).toEqual(expect.arrayContaining(["rent", "14,800", "deposit", "18,000", "june"]));
    expect(words).not.toContain("bellhaven");
    expect(new Set(words).size).toBe(words.length);
    expect(aroundFigures(doc(p("No figures.")))).toBe("");
  });
});
