import { describe, expect, it } from "vitest";
import { compareTerms, incrementIn, moneyIn, type FoundTerm, type TermsDraft, type TermsLine } from "./terms";

/** A draft beside an agreement's written terms (M5, Slice 6b), from terms as a model would have copied them. */

const line = (over: Partial<TermsLine> = {}): TermsLine => ({
  kind: "time",
  entryDate: "2026-12-10",
  timekeeperId: "dana",
  timekeeperName: "Dana Okafor",
  timekeeperRole: "owner",
  description: "Drafted the answer",
  minutes: 60,
  rateCents: 450_00,
  amountCents: 450_00,
  noCharge: false,
  ...over,
});
const sam = { timekeeperId: "sam", timekeeperName: "Sam Reyes", timekeeperRole: "attorney" };
const priya = { timekeeperId: "priya", timekeeperName: "Priya Natarajan", timekeeperRole: "paralegal" };
const expense = (cents: number) => line({ kind: "expense", timekeeperId: null, timekeeperName: null, timekeeperRole: null, minutes: null, rateCents: cents, amountCents: cents, description: "Expert's fee" });
const flat = (cents: number) => ({ ...expense(cents), kind: "flat_fee" as const, description: "Agreed fee" });

const draft = (lines: TermsLine[], over: Partial<TermsDraft> = {}): TermsDraft => ({
  today: "2026-12-29",
  increment: 6,
  lines,
  feesCents: 1_000_00,
  flatCents: 0,
  agreements: [{ id: "a", title: "Engagement letter", onMatter: true }],
  ...over,
});
let at = 0;
const term = (over: Partial<FoundTerm>): FoundTerm => {
  const words = over.words ?? over.value ?? "";
  return { kind: "rate", agreementId: "a", from: { index: at++, label: null, text: words }, words, value: "", who: "", whole: true, lines: [], ...over };
};
const rate = (value: string, who = "", over: Partial<FoundTerm> = {}) => term({ value, who, words: `${who} bills at ${value}`, ...over });
const check = (terms: FoundTerm[], d: TermsDraft) => {
  const got = compareTerms(terms, d);
  if (got.status !== "compared") throw new Error(got.status);
  const texts = (all: typeof got.differ) => all.map((t) => t.text);
  return { differ: texts(got.differ), read: texts(got.read), agree: texts(got.agree), other: got.other, lines: got.differ.map((t) => t.lines) };
};

describe("money in an agreement's words", () => {
  it("reads one plain amount, and what it's charged by", () => {
    expect(moneyIn("$450 per hour")).toEqual({ cents: 450_00, every: "hour" });
    expect(moneyIn("$1,250.50/hr")).toEqual({ cents: 1_250_50, every: "hour" });
    expect(moneyIn("$450 hourly")).toEqual({ cents: 450_00, every: "hour" });
    expect(moneyIn("$25,000.")).toEqual({ cents: 25_000_00, every: null });
    expect(moneyIn("US$900 a month")).toEqual({ cents: 900_00, every: "month" });
    for (const words of ["four hundred fifty dollars ($450) per hour", "Four Hundred Fifty and 00/100 Dollars ($450.00) per hour", "($450) per hour", "$450) per hour"]) expect(moneyIn(words), words).toEqual({ cents: 450_00, every: "hour" });
    expect(moneyIn("$5,000 dollars")).toEqual({ cents: 5_000_00, every: null });
  });
  it("leaves the rest to a person", () => {
    for (const words of ["$400 to $500 per hour", "$2 million", "$250K", "CA$450 per hour", "€450", "450", "30%", "$45,00", "Four Hundred Dollars", "$400 ($450)", "between $400 and ($450)", ""]) expect(moneyIn(words), words).toBeNull();
  });
});

describe("an increment in an agreement's words", () => {
  it.each([
    ["six (6) minutes", 6],
    ["one-tenth of an hour", 6],
    ["0.1 hour", 6],
    [".1 hours", 6],
    ["tenths of an hour (six minutes)", 6],
    ["quarter-hour", 15],
    ["fifteen minutes", 15],
    ["one-half hour", 30],
    ["one-quarter (15 minutes) of an hour", 15],
    ["six or fifteen minutes", null],
    ["a reasonable increment", null],
  ])("%s", (words, minutes) => expect(incrementIn(words)).toBe(minutes));
});

describe("rates", () => {
  it("finds a person's lines at another rate, whatever lines the model gave", () => {
    const d = draft([line({ rateCents: 650_00 }), line(), line({ ...sam, rateCents: 475_00 })]);
    expect(check([rate("$450 per hour", "Dana Okafor", { lines: [3] })], d)).toEqual({
      differ: ["Line 1 bills Dana Okafor at $650.00 an hour. The agreement has $450.00."],
      agree: ["Line 2 bills the agreed $450.00 an hour."],
      read: [],
      other: 0,
      lines: [[1]],
    });
  });
  it("knows a person by their last name when only one here has it", () => {
    expect(check([rate("$450 per hour", "Ms. Okafor")], draft([line({ rateCents: 500_00 })])).differ).toHaveLength(1);
    const two = draft([line({ rateCents: 500_00 }), line({ timekeeperId: "b", timekeeperName: "Ben Okafor", rateCents: 500_00 })]);
    expect(check([rate("$450 per hour", "Mx. Okafor", { lines: [1] })], two)).toMatchObject({ differ: [], read: ["Compare the rate on line 1 with this one."] });
  });
  it("never takes somebody else for them: only their own first name or its initial goes with their last", () => {
    const d = draft([line({ rateCents: 450_00 }), line({ timekeeperId: "laura", timekeeperName: "Laura James", rateCents: 300_00 })]);
    for (const who of ["Ben Okafor", "B. Okafor", "James Whitlock", "Laura Whitlock"]) expect(check([rate("$600 per hour", who)], d), who).toEqual({ differ: [], read: [], agree: [], other: 1, lines: [] });
    // Billed at the other one's rate, it isn't what was agreed for this person, and it's never said to be.
    const both = [rate("$450 per hour", "Dana Okafor"), rate("$600 per hour", "Ben Okafor")];
    expect(check(both, draft([line({ rateCents: 600_00 })]))).toMatchObject({ differ: ["Line 1 bills Dana Okafor at $600.00 an hour. The agreement has $450.00."], agree: [], other: 1 });
    for (const who of ["Ms. Okafor", "Attorney Okafor", "D. Okafor", "Dana M. Okafor", "Okafor, Dana", "Dana Okafor, Esq.", "Dana Okafor's"]) {
      expect(check([rate("$600 per hour", who)], d).differ, who).toEqual(["Line 1 bills Dana Okafor at $450.00 an hour. The agreement has $600.00."]);
    }
    const junior = draft([line({ timekeeperName: "Dana Okafor Jr." })]);
    expect(check([rate("$600 per hour", "Dana Okafor Sr.")], junior)).toMatchObject({ differ: [], other: 1 });
    expect(check([rate("$600 per hour", "Dana Okafor")], junior).differ).toHaveLength(1);
  });
  it("takes a role the firm has on file, and no closer word for one", () => {
    const d = draft([line({ ...priya, rateCents: 200_00 }), line({ rateCents: 450_00 })]);
    expect(check([rate("$175 per hour", "our paralegals")], d).differ).toEqual(["Line 1 bills Priya Natarajan at $200.00 an hour. The agreement has $175.00."]);
    for (const who of ["senior attorneys", "attorneys and paralegals", "partners"]) expect(check([rate("$300 per hour", who, { lines: [2] })], d), who).toMatchObject({ differ: [], read: ["Compare the rate on line 2 with this one."] });
  });
  it("puts a person's own rate before their role's, and that before everyone's", () => {
    const d = draft([line({ rateCents: 450_00 }), line({ ...sam, rateCents: 450_00 }), line({ ...priya, rateCents: 450_00 })]);
    const got = check([rate("$450 per hour", "Dana Okafor"), rate("$400 per hour", "attorneys"), term({ value: "$300 per hour", words: "Time is billed at $300 per hour" })], d);
    expect(got.differ).toEqual(["Line 2 bills Sam Reyes at $450.00 an hour. The agreement has $400.00.", "Line 3 bills Priya Natarajan at $450.00 an hour. The agreement has $300.00."]);
    expect(got.agree).toEqual(["Line 1 bills the agreed $450.00 an hour."]);
  });
  it("never holds one role's rate against everyone because its name was left out", () => {
    expect(check([term({ value: "$175 per hour", words: "Paralegal time is billed at $175 per hour", lines: [] })], draft([line()]))).toMatchObject({ differ: [], read: [], other: 1 });
    // The role is in the clause, and not in the words copied from it; or the copy doesn't say whose it is.
    const clause = { index: 3, label: null, text: "Paralegal time is billed at $175 per hour." };
    expect(check([term({ value: "$175 per hour", words: "$175 per hour", from: clause })], draft([line()]))).toMatchObject({ differ: [], other: 1 });
    expect(check([term({ value: "$175 per hour", words: "$175 per hour", who: null, lines: [1] })], draft([line()]))).toMatchObject({ differ: [], read: ["Compare the rate on line 1 with this one."] });
    expect(check([rate("$400 per hour", "all timekeepers")], draft([line()])).differ).toHaveLength(1);
  });
  it("leaves a rate for some of the work to a person", () => {
    const d = draft([line({ rateCents: 600_00, description: "Hearing" }), line()]);
    const got = check([rate("$450 per hour", "Dana Okafor"), rate("$600 per hour", "Dana Okafor", { whole: false, lines: [1], words: "$600 per hour in court" })], d);
    expect(got).toMatchObject({ differ: [], read: ["Line 1 bills Dana Okafor at $600.00 an hour. The agreement has $450.00, but this may be the rate for it."], agree: ["Line 2 bills the agreed $450.00 an hour."] });
  });
  it.each([
    ["half the usual rate", 225_00, "$225.00", ""],
    ["$500 to $700 per hour", 600_00, "$600.00", "Dana Okafor"],
  ])("never calls a line wrong that may be at a rate it can't read: %s", (words, cents, billed, who) => {
    const some = term({ value: words.startsWith("$") ? words : "", words: "Trial or travel is billed at " + words, who, whole: false });
    expect(check([rate("$450 per hour", "Dana Okafor"), some], draft([line({ rateCents: cents }), line()]))).toMatchObject({
      differ: [],
      read: ["Line 1 bills Dana Okafor at " + billed + " an hour. The agreement has $450.00, but this may be the rate for it."],
      agree: ["Line 2 bills the agreed $450.00 an hour."],
    });
  });
  it("isn't put off by a rate that can't be this person's", () => {
    // Sam's rate in court is no reason for Dana to be at it, and neither is one for partners beside Dana's own.
    const court = rate("$600 per hour", "Sam Reyes", { whole: false, words: "$600 per hour in court" });
    const partners = rate("$600 per hour", "partners", { lines: [1] });
    const d = draft([line({ rateCents: 600_00 }), line(sam)]);
    for (const t of [court, partners]) expect(check([rate("$450 per hour", "Dana Okafor"), t], d).differ).toEqual(["Line 1 bills Dana Okafor at $600.00 an hour. The agreement has $450.00."]);
    // With only everyone's rate to go by, a partner's may be Dana's.
    const everyone = term({ value: "$450 per hour", words: "Time is billed at $450 per hour" });
    expect(check([everyone, rate("$600 per hour", "partners")], draft([line({ rateCents: 600_00 })]))).toMatchObject({ differ: [], read: [expect.stringContaining("may be the rate for it")] });
  });
  it("goes by the newest agreement that has one", () => {
    const agreements = [{ id: "new", title: "Amendment", onMatter: true }, { id: "a", title: "Engagement letter", onMatter: true }];
    const terms = [rate("$450 per hour", "Dana Okafor"), rate("$500 per hour", "Dana Okafor", { agreementId: "new" })];
    expect(check(terms, draft([line({ rateCents: 500_00 })], { agreements }))).toMatchObject({ differ: [], agree: ["Line 1 bills the agreed $500.00 an hour."], other: 1 });
  });
  it("can't tell whether a rate by name was meant to outlast a newer one for everyone", () => {
    const agreements = [{ id: "new", title: "Amendment", onMatter: true }, { id: "a", title: "Engagement letter", onMatter: true }];
    const everyone = term({ value: "$500 per hour", words: "Time is billed at $500 per hour", agreementId: "new" });
    const named = rate("$400 per hour", "Dana Okafor");
    const at = (cents: number) => draft([line({ rateCents: cents })], { agreements });
    expect(check([everyone, named], at(400_00))).toMatchObject({ differ: [], read: ["Line 1 bills Dana Okafor at $400.00 an hour. The newer agreement has $500.00, but this may be the rate for it."] });
    // At neither rate, it isn't what was agreed; and a newer rate by name leaves nothing to ask.
    expect(check([everyone, named], at(420_00)).differ).toEqual(["Line 1 bills Dana Okafor at $420.00 an hour. The agreement has $500.00."]);
    expect(check([rate("$500 per hour", "Dana Okafor", { agreementId: "new" }), named], at(400_00)).differ).toHaveLength(1);
  });
  it("counts a rate for someone who isn't on the draft, a rate by the day, and work at no charge", () => {
    expect(check([rate("$475 per hour", "Sam Reyes")], draft([line()]))).toMatchObject({ differ: [], read: [], other: 1 });
    expect(check([rate("$3,000 per day", "Dana Okafor", { lines: [1] })], draft([line()]))).toMatchObject({ differ: [], read: ["Compare the rate on line 1 with this one."] });
    expect(check([rate("$450 per hour", "Dana Okafor")], draft([line({ rateCents: 650_00, noCharge: true })]))).toMatchObject({ differ: [], other: 1 });
  });
});

describe("what the fees come to", () => {
  const cap = (over: Partial<FoundTerm> = {}) => term({ kind: "cap", value: "$10,000", words: "Our fees will not exceed $10,000", ...over });
  it("compares a cap on all of them", () => {
    expect(check([cap()], draft([line()], { feesCents: 10_450_00 })).differ).toEqual(["Fees on this matter's invoices come to $10,450.00 with this draft. The agreement caps them at $10,000.00."]);
    expect(check([cap()], draft([line()], { feesCents: 10_000_00 })).agree).toEqual(["Fees on this matter's invoices come to $10,000.00 with this draft, within the agreed cap of $10,000.00."]);
  });
  it("leaves one on a phase, one with expenses in it, and a client's own to a person", () => {
    const d = draft([line()], { feesCents: 99_000_00 });
    for (const t of [cap({ whole: false }), cap({ words: "Fees and expenses will not exceed $10,000" }), cap({ value: "$10,000 per month" })]) expect(check([t], d)).toMatchObject({ differ: [], read: ["The agreement has a cap this can't compare. Read it beside the draft."] });
    expect(check([cap()], { ...d, agreements: [{ id: "a", title: "Terms", onMatter: false }] })).toMatchObject({ differ: [], read: [expect.stringContaining("can't compare")] });
  });
  it("compares flat fees, and asks about hours beside one", () => {
    const t = term({ kind: "flat_fee", value: "$5,000", words: "a flat fee of $5,000 for the review", lines: [1, 2] });
    const d = draft([flat(5_500_00), line()], { flatCents: 5_500_00, feesCents: 5_950_00 });
    expect(check([t], d)).toMatchObject({
      differ: ["Flat fees on this matter come to $5,500.00 with this draft. The agreement has $5,000.00."],
      read: ["Line 2 bills by the hour. Check that the agreed flat fee doesn't cover it."],
    });
    // Discounted to what was agreed.
    expect(check([t], { ...d, lines: [flat(5_500_00)], feesCents: 5_000_00 })).toMatchObject({ differ: [], agree: [expect.stringContaining("within the agreed $5,000.00")] });
  });
});

describe("the rest", () => {
  it("finds an expense over the limit for one", () => {
    const t = term({ kind: "expense_limit", value: "$500", words: "any expense over $500" });
    expect(check([t], draft([expense(620_00), expense(500_00)])).differ).toEqual(["Line 1 is an expense of $620.00. The agreement's limit for one is $500.00."]);
    expect(check([t], draft([expense(500_00)])).agree).toEqual(["No expense here is over the agreed $500.00."]);
    expect(check([{ ...t, whole: false }], draft([expense(620_00)]))).toMatchObject({ differ: [], read: [expect.stringContaining("can't compare")] });
    expect(check([t], draft([line()]))).toMatchObject({ differ: [], read: [], other: 1 });
  });
  it("holds a limit on one kind of expense against nothing, and an older limit neither once there's a newer", () => {
    const travel = term({ kind: "expense_limit", value: "$300", words: "any single travel expense over $300", lines: [1] });
    for (const whole of [true, false]) expect(check([{ ...travel, whole }], draft([expense(620_00)]))).toMatchObject({ differ: [], agree: [], read: [expect.stringContaining("can't compare")] });
    const agreements = [{ id: "new", title: "Amendment", onMatter: true }, { id: "a", title: "Engagement letter", onMatter: true }];
    const older = term({ kind: "expense_limit", value: "$500", words: "any expense over $500" });
    const newer = term({ kind: "expense_limit", value: "$1,000", words: "any expense over $1,000", agreementId: "new" });
    expect(check([older, newer], draft([expense(620_00)], { agreements }))).toEqual({ differ: [], read: [], agree: ["No expense here is over the agreed $1,000.00."], other: 1, lines: [] });
  });
  it("never says that work isn't billed, or needed a yes: only that it may be", () => {
    const d = draft([line({ description: "Travel to the site" }), expense(900_00), line({ noCharge: true })]);
    expect(check([term({ kind: "not_billed", words: "We do not bill for travel time", lines: [1, 3, 9] }), term({ kind: "consent", words: "We will ask before hiring an expert", lines: [2] })], d)).toMatchObject({
      differ: [],
      read: ["Line 1 may be work the agreement says isn't billed.", "Line 2 may need the client's yes first."],
    });
    expect(check([term({ kind: "consent", words: "We will ask before hiring an expert" })], d).other).toBe(1);
  });
  it("compares the invoice's own increment", () => {
    const t = term({ kind: "increment", value: "six (6) minutes" });
    expect(check([t], draft([line()], { increment: 15 })).differ).toEqual(["This draft bills time in steps of 15 minutes. The agreement has 6."]);
    expect(check([t], draft([line()])).agree).toEqual(["Time is billed in the agreed steps of 6 minutes."]);
    expect(check([t], draft([expense(1_00)], { increment: 15 })).other).toBe(1);
  });
  it("points at work left unbilled for twice as long as agreed", () => {
    const t = term({ kind: "frequency", value: "monthly", words: "We send invoices monthly" });
    expect(check([t], draft([line({ entryDate: "2026-10-01" }), line()])).read).toEqual(["The oldest work here is from Oct 1, 2026. The agreement has a bill every month."]);
    expect(check([t], draft([line({ entryDate: "2026-11-15" })])).other).toBe(1);
    expect(check([{ ...t, value: "every two months" }], draft([line({ entryDate: "2026-01-01" })])).other).toBe(1);
  });
  it("tells an agreement with no such terms from one whose terms couldn't be found again", () => {
    expect(compareTerms([], draft([line()]))).toEqual({ status: "none" });
    expect(compareTerms([], draft([line()]), 2)).toEqual({ status: "unbacked" });
  });
});
