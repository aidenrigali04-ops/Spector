import { describe, expect, it } from "vitest";
import { daysInWords, discountInWords, dueInWords, invoiceInWords, matterToBill, moneyInWords, type InvoiceWordsContext, type InvoiceWordsFound, type MatterToBill, type WorkToBill } from "./in-words";

/** A Tuesday. */
const TODAY = "2026-12-29";

describe("the days", () => {
  it.each([
    ["through December 15", null, "2026-12-15"],
    ["through Dec. 15th", null, "2026-12-15"],
    ["up to December 15, 2026", null, "2026-12-15"],
    ["through the 15th", null, "2026-12-15"],
    ["through 12/15", null, "2026-12-15"],
    ["through 12/15/26", null, "2026-12-15"],
    ["through Tuesday, December 15", null, "2026-12-15"],
    ["through last Friday", null, "2026-12-25"],
    ["through Friday", null, "2026-12-25"],
    ["as of yesterday", null, "2026-12-28"],
    ["through November", null, "2026-11-30"],
    ["through the end of November", null, "2026-11-30"],
    ["through year-end", null, "2026-12-31"],
    ["before December", null, "2026-11-30"],
    ["before December 15", null, "2026-12-14"],
    // The nearer one: next month's, and not the one eleven months ago.
    ["through January 5", null, "2027-01-05"],
    ["since October 1", "2026-10-01", null],
    ["from November on", "2026-11-01", null],
    ["after December 1", "2026-12-02", null],
    ["since Monday", "2026-12-28", null],
    ["in November", "2026-11-01", "2026-11-30"],
    ["for November", "2026-11-01", "2026-11-30"],
    ["November 2025", "2025-11-01", "2025-11-30"],
    ["all time in November", "2026-11-01", "2026-11-30"],
    ["December so far", "2026-12-01", "2026-12-31"],
    ["last month", "2026-11-01", "2026-11-30"],
    ["this month", "2026-12-01", "2026-12-31"],
    ["last week", "2026-12-20", "2026-12-26"],
    ["the last two weeks", "2026-12-15", "2026-12-29"],
    ["the past 30 days", "2026-11-29", "2026-12-29"],
    ["last quarter", "2026-07-01", "2026-09-30"],
    ["Q3", "2026-07-01", "2026-09-30"],
    ["the third quarter of 2026", "2026-07-01", "2026-09-30"],
    ["in 2026", "2026-01-01", "2026-12-31"],
    ["on December 4", "2026-12-04", "2026-12-04"],
    ["Dec 1-15", "2026-12-01", "2026-12-15"],
    ["December 1 to 15", "2026-12-01", "2026-12-15"],
    ["Nov 1 – Nov 30", "2026-11-01", "2026-11-30"],
    ["from November 1 to December 15, 2026", "2026-11-01", "2026-12-15"],
    ["between October 5 and October 20", "2026-10-05", "2026-10-20"],
    ["11/1-11/30", "2026-11-01", "2026-11-30"],
    ["2026-12-01 to 2026-12-15", "2026-12-01", "2026-12-15"],
    ["October through November", "2026-10-01", "2026-11-30"],
    ["everything", null, null],
    ["to date", null, null],
    ["since the last invoice", null, null],
  ])("reads “%s”", (words, from, to) => expect(daysInWords(words, TODAY)).toEqual({ from, to }));

  it.each(["since the hearing", "mid-December", "the deposition", "through February 30", "from December 15 to December 1", "a while", "15", "within 30 days of closing", "every Friday", ""])("leaves “%s” to the person", (words) => expect(daysInWords(words, TODAY)).toBeNull());

  it("turns the year with the firm's day", () => {
    expect(daysInWords("in December", "2027-01-04")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(daysInWords("last month", "2027-01-04")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(daysInWords("last quarter", "2027-01-04")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(daysInWords("through year end", "2027-01-04")).toEqual({ from: null, to: "2026-12-31" });
    expect(daysInWords("through the end of the month", "2027-01-28")).toEqual({ from: null, to: "2027-01-31" });
    expect(daysInWords("since the beginning of the year", "2027-01-28")).toEqual({ from: "2027-01-01", to: null });
    expect(dueInWords("due by month end", "2027-01-04")).toEqual({ kind: "date", date: "2027-01-31" });
    expect(daysInWords("Dec 20 to Jan 3", "2027-01-04")).toEqual({ from: "2026-12-20", to: "2027-01-03" });
    expect(daysInWords("the last month", "2027-03-31")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(daysInWords("the past 1 month", "2027-03-31")).toEqual({ from: "2027-02-28", to: "2027-03-31" });
  });
});

describe("the terms", () => {
  it.each([
    ["net 15", { kind: "net", days: 15 }],
    ["Net-30 terms", { kind: "net", days: 30 }],
    ["due in 45 days", { kind: "net", days: 45 }],
    ["thirty days", { kind: "net", days: 30 }],
    ["within 30 days of receipt", { kind: "net", days: 30 }],
    ["due on receipt", { kind: "on_receipt" }],
    ["due January 15", { kind: "date", date: "2027-01-15" }],
    ["payable by January 15, 2027", { kind: "date", date: "2027-01-15" }],
    ["due next Friday", { kind: "date", date: "2027-01-01" }],
    ["due the 15th", { kind: "date", date: "2027-01-15" }],
    ["by the end of January", { kind: "date", date: "2027-01-31" }],
  ])("reads “%s”", (words, terms) => expect(dueInWords(words, TODAY)).toEqual(terms));

  it("isn't a day that just went by, taken as next year's", () => {
    expect(dueInWords("due December 15", TODAY)).toBeNull();
    expect(dueInWords("due October 15", TODAY)).toBeNull();
    expect(dueInWords("due March 1", TODAY)).toEqual({ kind: "date", date: "2027-03-01" });
  });

  it.each(["net 10", "in two weeks", "due December 1, 2026", "30 days after the hearing", "in January", "whenever"])("leaves “%s” to the firm's own", (words) => expect(dueInWords(words, TODAY)).toBeNull());
});

describe("the amounts", () => {
  it.each([
    ["$2,500", 250_000],
    ["a flat 2500 dollars", 250_000],
    ["$2,500.50", 250_050],
    ["5k", 500_000],
    ["$2.5k", 250_000],
    ["$ 400", 40_000],
    ["$5 thousand", 500_000],
    ["$5 grand", 500_000],
    ["$2 million", 200_000_000],
    ["$25 hundred", 250_000],
    ["$5K flat", 500_000],
    ["Flat fee: $1500", 150_000],
  ])("reads “%s”", (words, cents) => expect(moneyInWords(words)).toBe(cents));
  it.each(["", "a fair fee", "$500 or $600", "$2,50", "$0", "$1,000,000,000", "$1.2345k", "$12.345", "$1,200 for 3 hours", "$150 each", "$150 per page", "$400 an hour", "about $400", "up to $400", "$400ish", "minus $300", "-$300", "50 cents", "€400", "$5 dozen", "30", "1042", "2026", "2,500.50", "Flat fee: 1500", "10k", "10-K", "$5 thousand thousand"])("doesn't guess at “%s”", (words) => expect(moneyInWords(words)).toBeNull());

  it.each([
    ["10% off", { kind: "percent", basisPoints: 1000 }],
    ["a 12.5 percent courtesy discount", { kind: "percent", basisPoints: 1250 }],
    ["$500 off", { kind: "amount", cents: 50_000 }],
    ["half off", null],
    ["110% off", null],
    ["10% off or 15%", null],
  ])("reads the discount in “%s”", (words, discount) => expect(discountInWords(words)).toEqual(discount));
});

describe("the matter", () => {
  const m = (id: string, number: string, name: string, clientName: string, also: string[] = []): MatterToBill => ({ id, number, name, clientName, also });
  const dispute = m("dispute", "2026-0142", "Contract dispute", "Bellhaven Group LLC", ["Bellhaven Holdings"]);
  const lease = m("lease", "2026-0188", "Lease renewal", "Bellhaven Group LLC", ["Bellhaven Holdings"]);
  const deal = m("deal", "2025-0091", "Ridgeway acquisition", "Ridgeway Capital");
  const all = [dispute, lease, deal];
  const is = (words: string, matters = all) => {
    const found = matterToBill(words, matters);
    return found.is?.id ?? found.could.map((x) => x.id);
  };

  it("finds it by its client, its name or its number", () => {
    expect(is("Bill Bellhaven for the contract dispute through December 15, net 15")).toBe("dispute");
    expect(is("invoice Bellhaven's lease renewal, 10% off")).toBe("lease");
    expect(is("Bill Ridgeway for November")).toBe("deal");
    expect(is("Invoice for 2026-0188")).toBe("lease");
    expect(is("bill the lease renewal")).toBe("lease");
  });
  it("asks when more than one fits, or the words could mean one that isn't here", () => {
    expect(is("Bill Bellhaven through December 15, 2026")).toEqual(["dispute", "lease"]);
    expect(is("Bill Bellhaven Group for everything")).toEqual(["dispute", "lease"]);
    expect(is("Bill the dispute")).toEqual(["dispute"]);
  });
  it("finds none in days, amounts and billing words, or in a name nobody has", () => {
    expect(is("Bill all the time since October 2026, $2,026 flat, net 30")).toEqual([]);
    expect(is("Bill Harborview for the merger")).toEqual([]);
    expect(is("Bill the client")).toEqual([]);
    // A month is no client's name.
    expect(is("Bill everything in May", [m("may", "2026-0300", "Permit", "May Construction")])).toEqual([]);
    expect(is("Bill May Construction for the permit", [m("may", "2026-0300", "Permit", "May Construction")])).toBe("may");
  });
});

describe("what it comes to", () => {
  const dana = { id: "dana", name: "Dana Okafor" };
  const sam = { id: "sam", name: "Sam Reyes" };
  const time = (id: string, day: string, who: typeof dana, words: string, over: Partial<WorkToBill> = {}): WorkToBill => ({ id, kind: "time", day, who, words, minutes: 60, cents: 45_000, noCharge: false, ...over });
  const work = [
    time("draft", "2026-11-20", dana, "Drafted the answer"),
    time("travel", "2026-12-04", sam, "Travel to the deposition"),
    time("call", "2026-12-10", sam, "Call with opposing counsel"),
    time("gift", "2026-12-11", dana, "Introductory call", { noCharge: true }),
    time("late", "2026-12-20", dana, "Reviewed the exhibits"),
    { id: "copies", kind: "expense", day: "2026-12-05", who: sam, words: "Copies", minutes: null, cents: 4_500, noCharge: false } satisfies WorkToBill,
  ];
  const nothing: InvoiceWordsFound = { work: "all", days: null, choices: [], fees: [], due: null, discount: null, memo: null, left: [] };
  const context: InvoiceWordsContext = { work, given: work.length, billsTime: true, billed: [], fees: [{ id: "review", name: "Lease review", description: "Review of a commercial lease", priceCents: 250_000 }], me: "dana", today: TODAY };
  const read = (over: Partial<InvoiceWordsFound>, on: Partial<InvoiceWordsContext> = {}) => invoiceInWords({ ...nothing, ...over }, { ...context, ...on });
  const ids = (got: { work: { id: string }[] }) => got.work.map((w) => w.id);

  it("takes everything unbilled, and the firm's own terms, when nothing else is said", () => {
    expect(read({})).toEqual({ work, free: [], stays: 0, days: null, choices: [], fees: [], terms: null, discount: null, discountFrom: null, memo: null, notes: [] });
  });

  it("keeps to the days, and says when it can't work them out", () => {
    expect(ids(read({ days: "through December 15" }))).toEqual(["draft", "travel", "call", "gift", "copies"]);
    expect(ids(read({ days: "in November" }))).toEqual(["draft"]);
    const got = read({ days: "since the hearing" });
    expect([ids(got).length, got.days, got.notes]).toEqual([6, null, ["Spector can't work out the days in “since the hearing”, so the work isn't limited by day."]]);
  });

  it("leaves out, keeps to, or doesn't charge for what the words mean", () => {
    const got = read({ days: "in December", choices: [{ what: "leave_out", words: "the travel", work: ["travel"] }, { what: "no_charge", words: "the call", work: ["call", "gift", "draft"] }] });
    expect([ids(got), got.free, got.notes]).toEqual([["call", "gift", "late", "copies"], ["call"], []]);
    expect(got.choices[0]).toEqual({ what: "leave_out", words: "the travel", work: [{ id: "travel", day: "2026-12-04", who: "Sam Reyes", words: "Travel to the deposition" }] });
    // A piece outside the days isn't shown as chosen.
    expect(got.choices[1]!.work.map((w) => w.id)).toEqual(["call", "gift"]);
    expect(ids(read({ choices: [{ what: "only", words: "the call", work: ["call"] }, { what: "only", words: "the copies", work: ["copies"] }] }))).toEqual(["call", "copies"]);
  });

  it("puts nothing on for “only” when nothing fits", () => {
    const got = read({ choices: [{ what: "only", words: "the appeal", work: [] }] });
    expect([ids(got), got.notes]).toEqual([[], ["None of this work fits “the appeal”."]]);
  });

  it("works out whose time it is by itself", () => {
    expect(ids(read({ choices: [{ what: "only", words: "Sam's time", work: ["draft"] }] }))).toEqual(["travel", "call"]);
    expect(ids(read({ choices: [{ what: "only", words: "Sam", work: [] }] }))).toEqual(["travel", "call", "copies"]);
    expect(ids(read({ choices: [{ what: "leave_out", words: "my hours", work: [] }] }))).toEqual(["travel", "call", "copies"]);
    // More than whose it is: which of them is read, not worked out.
    expect(ids(read({ choices: [{ what: "only", words: "Sam's calls", work: ["call"] }] }))).toEqual(["call"]);
  });

  it("bills by the fee terms", () => {
    const got = read({}, { billsTime: false });
    expect([ids(got), got.notes]).toEqual([["copies"], ["This matter isn't billed by the hour, so its time isn't on the draft. You can add it in the editor."]]);
    expect(read({ work: "expenses" }, { billsTime: false }).notes).toEqual([]);
    expect(ids(read({ work: "expenses" }))).toEqual(["copies"]);
    expect(ids(read({ work: "time" }))).toEqual(["draft", "travel", "call", "gift", "late"]);
  });

  it("bills an amount by the words for it, and one of the firm's flat fees as the firm has it", () => {
    const got = read({ work: "none", fees: [{ words: "the lease review", amount: "$2,000", fee: null }, { words: "lease review", amount: null, fee: "review" }] });
    // Each says what it was read from: the stretch of the request where that's known, and otherwise its own words.
    expect([got.work, got.fees]).toEqual([[], [{ id: null, kind: "flat_fee", words: "Lease review", cents: 200_000, from: "the lease review" }, { id: "review", kind: "flat_fee", words: "Review of a commercial lease", cents: 250_000, from: "lease review" }]]);
    expect(read({ fees: [{ words: "the filing fee", amount: "$400", fee: null, from: "$400 for the filing fee" }] }).fees).toEqual([{ id: null, kind: "expense", words: "Filing fee", cents: 40_000, from: "$400 for the filing fee" }]);
    // The same cost, recorded and typed, isn't billed twice without a word.
    const typed = { words: "the copies", amount: "$45", fee: null };
    expect(read({ fees: [typed] }).notes).toEqual(["An expense of $45.00 is already recorded (“Copies”) and on this draft, so “Copies” may be on it twice."]);
    expect(read({ work: "none", fees: [typed] }).notes).toEqual(["An expense of $45.00 is already recorded (“Copies”). It isn't on this draft and stays unbilled, so it could be billed again."]);
    const other = read({ work: "none", fees: [{ words: "lease review", amount: "$2,000", fee: "review" }] });
    expect([other.fees[0]!.cents, other.notes]).toEqual([200_000, ["Your flat fee “Lease review” has another price. The draft has the one you typed."]]);
    // Nor are the hours behind a flat fee.
    const flat = { words: "the lease review", amount: "$2,500", fee: null };
    expect(read({ fees: [flat] }).notes).toEqual(["The flat fee goes on beside 4 time entries billed by the hour."]);
    expect(read({ fees: [flat], choices: [{ what: "only", words: "the call", work: ["call"] }] }).notes).toEqual(["The flat fee goes on beside 1 time entry billed by the hour."]);
    expect(read({ work: "expenses", fees: [flat] }).notes).toEqual([]);
    expect(read({ fees: [{ words: "the closing", amount: null, fee: null }, { words: "the filing", amount: "$200 or $300", fee: null }] })).toMatchObject({
      fees: [],
      notes: ["“the closing” has no amount, so it isn't on the draft.", "Spector can't be sure of the amount in “$200 or $300”, so “the filing” isn't on the draft."],
    });
  });

  it("says where the same cost or fee already is: another draft, or an invoice by its number", () => {
    const filing = { words: "the filing fee", amount: "$400", fee: null };
    const at = (number: string | null, over = {}) => ({ kind: "expense" as const, words: "Court filing fee", cents: 40_000, number, ...over });
    expect(read({ work: "none", fees: [filing] }, { billed: [at(null), at("1042")] }).notes).toEqual([
      "An expense of $400.00 (“Court filing fee”) is already on another draft, so “Filing fee” may be billed twice.",
      "An expense of $400.00 (“Court filing fee”) is already on invoice 1042, so “Filing fee” may be billed twice.",
    ]);
    // The same thing at another amount, and nothing else of the matter's.
    expect(read({ work: "none", fees: [filing] }, { billed: [at("1042", { cents: 43_500 }), at("1043", { words: "Courier", cents: 2_500 })] }).notes).toEqual([expect.stringContaining("An expense of $435.00 (“Court filing fee”) is already on invoice 1042")]);
    expect(read({ work: "none", fees: [{ words: "the lease review", amount: "$2,500", fee: null }] }, { billed: [at("1042", { kind: "flat_fee", words: "Lease review", cents: 250_000 })] }).notes).toEqual([expect.stringContaining("A flat fee of $2,500.00 (“Lease review”) is already on invoice 1042")]);
    // Named without an amount, it's found all the same.
    expect(read({ work: "none", fees: [{ words: "the copies", amount: null, fee: null }] }).notes).toEqual(["“the copies” has no amount, so it isn't on the draft.", "An expense of $45.00 is already recorded (“Copies”). It isn't on this draft."]);
  });

  it("puts on no money that comes off, is the client's to hold, or isn't certain, and says so", () => {
    const got = (not: "off" | "held" | "unsure", amount: string, words = "it") => read({ work: "none", fees: [{ words, amount, fee: null, not }] });
    expect(got("off", "minus a $300 credit")).toMatchObject({ fees: [], notes: ["“minus a $300 credit” takes money off, so it isn't on the draft as a charge. You can give a discount in the editor."] });
    expect(got("held", "a $5,000 retainer")).toMatchObject({ fees: [], notes: ["“a $5,000 retainer” is money to hold for the client, and not a fee yet, so it isn't on the draft. Ask for it under Retainers."] });
    expect(got("unsure", "$150 each for three")).toMatchObject({ fees: [], notes: ["Spector can't be sure of the amount in “$150 each for three”, so it isn't on the draft."] });
    // Not at the firm's price for it either.
    expect(read({ work: "none", fees: [{ words: "the lease review", amount: "$150 each", fee: "review", not: "unsure" }] }).fees).toEqual([]);
  });

  it("doesn't bill what the words say not to charge", () => {
    const got = read({ work: "none", fees: [{ words: "the scan", amount: "$300 for the scan, no charge", fee: null, not: "free" }] });
    expect(got).toMatchObject({ fees: [], notes: ["“$300 for the scan, no charge” isn't to be charged, by your words, so it isn't on the draft."] });
    expect(read({ work: "none", fees: [{ words: "the lease review", amount: "half the lease review", fee: "review", not: "unsure" }] }).fees).toEqual([]);
  });

  it("says when a choice is about work that none of is on the draft", () => {
    const got = read({ work: "none", fees: [{ words: "the lease review", amount: "$100", fee: null }], choices: [{ what: "no_charge", words: "the call", work: ["call"] }] });
    expect(got.work).toEqual([]);
    expect(got.notes).toContain("“the call” is about recorded work, and none of that is on this draft.");
  });

  it("has the terms, the discount and the note, and says what it can't use", () => {
    expect(read({ due: "net 15", discount: "10% off", memo: "Thank you" })).toMatchObject({ terms: "net_15", discount: { kind: "percent", basisPoints: 1000 }, discountFrom: "10% off", memo: "Thank you", notes: [] });
    expect(read({ discount: "10% off", discountFrom: "10% off the whole bill" }).discountFrom).toBe("10% off the whole bill");
    expect(read({ due: "net 10", discount: "a little off", left: ["email it Friday", "send"] })).toMatchObject({
      terms: null,
      discount: null,
      discountFrom: null,
      notes: ["“net 10” isn't among an invoice's terms (on receipt, Net 15, 30, 45 or 60, or a day to come), so your usual terms stay.", "Spector can't read a discount in “a little off”, so there's none on the draft.", "Not used: “email it Friday”.", "This only makes a draft. Nothing is sent from here."],
    });
  });

  it("says when not all of the work was read, or fits", () => {
    const many = Array.from({ length: 510 }, (_, i) => time(`t${i}`, "2026-12-01", dana, `Work ${i}`));
    const got = read({ choices: [{ what: "leave_out", words: "the travel", work: ["t3"] }], fees: [{ words: "the review", amount: "$100", fee: null }] }, { work: many, given: 120 });
    expect([got.work.length, got.notes]).toEqual([499, ["Spector read the first 120 of 510 pieces of work for this. Check the rest.", "An invoice holds 500 lines, so 10 pieces of work are left for another.", "The flat fee goes on beside 499 time entries billed by the hour."]]);
    expect(read({}, { work: many, given: 120 }).notes).toEqual(["An invoice holds 500 lines, so 10 pieces of work are left for another."]);
  });
});
