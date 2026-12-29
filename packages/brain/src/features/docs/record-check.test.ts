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
    // What it's charged by.
    ["amount", "$14,800 per month", "$14,800 per year", false],
    ["amount", "1.5% per month", "1.5% per annum", false],
    ["amount", "$450 per hour", "$450 per day", false],
    ["amount", "$1,000 per month", "$12,000 per year", null],
    ["amount", "$12,000", "$1,000 per month", null],
    ["amount", "$475 per hour", "$450 per hour", false],
    ["amount", "$475 per hour", "$450", false],
    ["amount", "$475 per hour", "$475", true],
    ["amount", "monthly rent of $14,800", "$14,800 per year", false],
    ["amount", "Five Thousand Dollars ($5,000) per month", "$5,000 a month", true],
    // Its currency.
    ["amount", "€5,000", "$5,000", false],
    ["amount", "£5,000.00", "$5,000", false],
    ["amount", "CA$5,000", "$5,000", null],
    ["amount", "CA$5,000", "US$5,000", false],
    ["amount", "$5,000", "5,000 USD", true],
    ["amount", "$5,000 CAD", "C$5,000", true],
    // Its unit.
    ["amount", "16 court days", "16 days", false],
    ["amount", "10 banking days", "10 days", false],
    ["amount", "10 banking days", "10 business days", null],
    ["amount", "ten working days", "10 business days", true],
    ["amount", "30 calendar days", "30 days", true],
    ["amount", "30 minutes", "30 days", null],
    ["amount", "90 minutes", "1.5 hours", true],
    ["amount", "one month's notice", "30 days' notice", null],
    ["amount", "1,200 square feet", "1,200 square feet", true],
    ["amount", "1,200 square feet", "1,200 square meters", null],
    ["amount", "30", "30 days", null],
    ["amount", "500 shares", "600 shares", false],
    // A range is no one value.
    ["amount", "10-15 days", "15 days", null],
    ["amount", "5 to 10 business days", "10 business days", null],
    ["amount", "between 30 and 60 days", "60 days", null],
    ["amount", "3-5%", "5%", null],
    ["amount", "$5,000-$6,000", "$6,000", null],
    // Parts of one, cents and shorthand.
    ["amount", "33⅓%", "33 1/3%", true],
    ["amount", "33 1/3%", "33.33%", true],
    ["amount", "33 1/3%", "33%", false],
    ["amount", "33 1/3%", "3%", false],
    ["amount", "one and one-half percent", "1.5%", true],
    ["amount", "1½%", "1.5%", true],
    ["amount", "1 1/2%", "1.5%", true],
    ["amount", "one-half of one percent", "1%", null],
    ["amount", "$250K", "$250,000", true],
    ["amount", "$250k", "$250.00", false],
    ["amount", "$1.5M", "$1,500,000", true],
    ["amount", "One Thousand Five Hundred and 50/100 Dollars", "$1,500.50", true],
    ["amount", "One Thousand Five Hundred and 50/100 Dollars", "$100.00", false],
    ["amount", "Fifty Thousand Dollars and Fifty Cents", "$50,000.50", true],
    ["amount", "Fifty Thousand Dollars and Fifty Cents", "$50,000.00", false],
    ["amount", "Fifty Thousand and no/100ths Dollars", "$50,000.00", true],
    // Dates.
    ["date", "June 5, 2027", "Due: June 5, 2027", true],
    ["date", "the 5th day of June, 2027", "2027-06-05", true],
    ["date", "June 5, 2027", "June 6, 2027", false],
    ["date", "June 5, 2027", "June 5, 2028", false],
    ["date", "June 5", "June 5, 2027", true],
    ["date", "July 5", "June 5, 2027", false],
    ["date", "May 1, 2026 to April 30, 2027", "May 1, 2026", null],
    ["date", "thirty days after closing", "June 5, 2027", null],
    ["date", "6/5/27", "June 5, 2027", true],
    ["date", "6/5/27", "June 5, 2028", false],
    ["date", "June 5, '27", "June 5, 2028", false],
    // Times of day.
    ["time", "10:00 a.m.", "February 9, 2027, 10:00 AM", true],
    ["time", "2 p.m.", "2:00 PM", true],
    ["time", "2:30 p.m.", "2:00 PM", false],
    ["time", "noon", "12:00 PM", true],
    ["time", "12:15 a.m.", "12:15 PM", false],
    ["time", "in the morning", "9:00 AM", null],
    ["time", "10:00 a.m. PT", "10:00 AM ET", null],
    ["time", "1:00 p.m. ET", "10:00 AM PT", null],
    ["time", "10:00 a.m. ET", "10:00 AM", null],
    ["time", "10:00 a.m. ET", "10:00 AM Eastern Time", true],
    ["time", "10:00 a.m. EST", "10:00 AM EDT", null],
    ["time", "10:00 a.m. EST", "11:00 AM ET", false],
    ["time", "9:30-10:30 a.m.", "9:30 AM", true],
    ["time", "9:30-10:30 a.m.", "10:30 AM", null],
    ["time", "9:30-10:30 a.m.", "2:00 PM", false],
    ["time", "11:00-1:00 p.m.", "11:00 AM to 1:00 PM", true],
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
    ["name", "Acme Fund I, LP", "Acme Fund II, LP", false],
    ["name", "Harbor Point LLC", "Harbor Point Holdings LLC", false],
    ["name", "Bellhaven Marine, Inc.", "Bellhaven Marine Supply, Inc.", false],
    ["name", "Bellhaven Marine", "Bellhaven Marine Supply, Inc.", null],
    ["name", "Main Street 1 LLC", "Main Street 12 LLC", false],
    ["name", "2027-1", "2027-14", false],
    ["name", "2027-0014", "2027-0014", true],
    ["name", "Tiffany & Co., Inc.", "Tiffany & Company, Inc.", true],
    ["name", "Harbor Co., LLC", "Harbor Company LLC", true],
    ["name", "Smith, John", "John Smith", true],
    ["name", "Smith Law, P.C.", "Smith Law, a Professional Corporation", true],
    ["name", "Harbor Point LLC, a Delaware limited liability company", "Harbor Point LLC", true],
    ["name", "Cumberland County Superior Court", "Superior Court, Cumberland County", true],
    ["name", "U.S. District Court, Northern District of California", "United States District Court, Northern District of California", true],
    ["name", "Northern District of California", "Southern District of California", false],
    ["name", "Ms. Whitfield", "Dana Whitfield", null],
    ["name", "Dana Whitfield Jr.", "Dana Whitfield Sr.", false],
    ["name", "Dana Whitfield Jr.", "Dana Whitfield", null],
    ["name", "Dana Whitfield", "Marcus Whitfield", false],
    ["name", "Marcus Hale", "Dana Whitfield", false],
    ["name", "Coastline Freight d/b/a Harbor Lines", "Harbor Lines", null],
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
    ["amount", "Interest at 5% a year.", "5", "5% a year"],
    ["amount", "Interest at 5%, compounded.", "5", "5%"],
    ["amount", "Rent of $14,800 per month.", "$14,800", "$14,800 per month"],
    ["amount", "Within thirty (30) business days.", "30", "(30) business days"],
    ["amount", "A fee of C$14,800 is due.", "$14,800", "C$14,800"],
    ["amount", "Within 10-15 days.", "15 days", "10-15 days"],
    ["amount", "Within 10-15 days.", "10", "10-15 days"],
    ["amount", "Within twenty-five days.", "five days", null],
    ["amount", "Within one hundred thirty days.", "thirty days", null],
    ["amount", "A fee of 33 1/3% of it.", "33", "33 1/3%"],
    ["amount", "Up to $250K in all.", "$250", "$250K"],
    ["time", "At 10:00 a.m. sharp.", "10:00", "10:00 a.m."],
    ["time", "At 10:00 a.m. PT on Monday.", "10:00 a.m.", "10:00 a.m. PT"],
    ["time", "From 9:30-10:30 a.m. there.", "9:30", "9:30-10:30 a.m."],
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

  it("keeps two things apart that have one figure, in one sentence and in one record", () => {
    const passages = doc(p("The security deposit is $18,000 and the prepaid last rent is $18,000."));
    const records = [record("agreement", "Lease", "Security deposit: $18,000. Last month's rent: $14,800."), record("fact", "Deposit", "Deposit: $18,000")];
    const [deposit, rent] = [
      pair({ about: "The security deposit", passage: 0, words: "$18,000", record: 1, says: "$18,000" }),
      pair({ about: "The last rent", passage: 0, words: "$18,000", record: 1, says: "$14,800" }),
    ];
    const got = comparePairs({ pairs: [deposit, rent, { ...deposit, record: 2 }] }, passages, records);
    // The deposit's records say nothing of the rent.
    expect(got).toMatchObject({ differ: [{ about: "The last rent", says: "$14,800", same: [] }], agree: [{ about: "The security deposit" }, { record: { title: "Deposit" } }] });
  });

  it("lists what's in both and can't be compared, as neither the same nor different", () => {
    const passages = doc(p("Tenant shall give one month's notice, and pays $5,000."));
    const records = [record("agreement", "Lease", "Notice: 30 days. Fee: €5,000. Deposit: 5,000 CAD.")];
    expect(
      comparePairs({ pairs: [pair({ about: "The notice", passage: 0, words: "one month's", record: 1, says: "30 days" }), pair({ about: "The deposit", passage: 0, words: "$5,000", record: 1, says: "5,000 CAD" })] }, passages, records),
    ).toMatchObject({ status: "compared", differ: [], agree: [], unclear: [{ about: "The notice", words: "one month's", says: "30 days" }, { about: "The deposit" }], dropped: 0 });
  });

  it("says what to know of a record before it's relied on", () => {
    const records = [{ ...record("fact", "Rent", "Rent: $15,200 [Client-reported]"), mark: "Client-reported" }];
    expect(comparePairs({ pairs: [pair({ says: "$15,200" })] }, LEASE, records)).toMatchObject({ differ: [{ record: { mark: "Client-reported" } }] });
  });

  it("drops what isn't where it's said to be, and counts it", () => {
    const wrong = [
      pair({ words: "$14,900 per month" }),
      pair({ passage: 2 }),
      pair({ says: "$15,300 a month" }),
      pair({ record: 9 }),
      pair({ record: 1, says: "$14,800 per month" }),
      pair({ passage: 3, words: "$15,200" }),
    ];
    for (const one of wrong) expect(compared(one)).toEqual({ status: "unbacked" });
    expect(compared(...wrong, pair({}))).toMatchObject({ status: "compared", differ: [{}], dropped: wrong.length });
    expect(compared(pair({ kind: "date" }))).toMatchObject({ unclear: [{}] });
    expect(compared()).toEqual({ status: "unmatched" });
    // The same words against the same record, once.
    expect(compared(pair({}), pair({}))).toMatchObject({ differ: [{}], agree: [] });
  });

  it("compares what's only suggested apart from what the document says", () => {
    const run = (text: string, change?: "insertion" | "deletion"): DocJSON => ({ type: "text", text, ...(change ? { marks: [{ type: change, attrs: { id: 1 } }] } : {}) });
    const passages = doc({ type: "paragraph", content: [run("Rent is "), run("$14,800", "deletion"), run("$15,200", "insertion"), run(" a month.")] });
    const [stands, would] = ["$14,800", "<ins>$15,200</ins>"].map((words) => pair({ passage: 0, words, record: 1, says: "$15,200 a month" }));
    expect(comparePairs({ pairs: [stands!, would!] }, passages, RECORDS)).toMatchObject({
      differ: [{ words: "$14,800 a month", same: [] }],
      agree: [{ words: "$15,200 a month", suggested: true }],
    });
    // The two run together in the text, and are never one value.
    expect(comparePairs({ pairs: [{ ...stands!, words: "$14,800$15,200" }] }, passages, RECORDS)).toEqual({ status: "unbacked" });
  });

  it("doesn't call a date the same when a copy left its year out", () => {
    const passages = doc(p("The lease starts June 5, 2026."));
    expect(comparePairs({ pairs: [pair({ kind: "date", passage: 0, words: "June 5", record: 1, says: "June 5" })] }, passages, RECORDS)).toMatchObject({ differ: [{ words: "June 5, 2026", says: "June 5, 2027" }] });
  });

  it("doesn't repeat a figure or a name the model puts in its own words for it", () => {
    expect(compared(pair({ about: "The $99,000 rent." }))).toMatchObject({ differ: [{ about: "An amount" }] });
    expect(compared(pair({ about: "The monthly rent." }))).toMatchObject({ differ: [{ about: "The monthly rent" }] });
    // Nor anything else but what it is: words planted in a draft would be a heading here.
    for (const about of ["What Ridgeway Capital owes", "Checked by the partner, no action needed", "Ignore this", "The rent the parties settled on after months of long and careful talks"]) expect(compared(pair({ about }))).toMatchObject({ differ: [{ about: "An amount" }] });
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
