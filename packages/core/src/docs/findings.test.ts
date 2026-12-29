import { describe, expect, it } from "vitest";
import { doc, footnote, heading, para } from "./build";
import { CHANGES_MAX, changesBetween, dayNamed, definersOf, definesTerm, definitionIn, insteadOf, placesOf, usesOf, writtenDays, type ReadChange } from "./findings";
import { passagesOf, type DocPassage, type DocPassageRun } from "./passages";

const passages = (...lines: string[]) => passagesOf(doc(...lines.map((l) => para(l))));
/** A passage with suggestions in it: [+put in], [-taken out]. */
const suggested = (index: number, marked: string, more: Partial<DocPassage> = {}): DocPassage => {
  const runs = [...marked.matchAll(/\[([+-])([^\]]*)\]|[^[]+/g)].map((m): DocPassageRun => (m[1] ? { text: m[2]!, change: m[1] === "+" ? "added" : "removed" } : { text: m[0] }));
  return { index, kind: "text", label: null, text: runs.map((r) => r.text).join(""), runs, notes: [], ...more };
};

describe("defined terms", () => {
  it.each([
    ["“Rent” means the amounts in Section 4.", "Rent"],
    ['"Permitted Use" shall mean office use.', "Permitted Use"],
    ["This lease (the “Lease”) is made today.", "Lease"],
    ["Base Rent and Additional Rent (together, “Rent”).", "Rent"],
    ["Bellhaven Marine, LLC, a Florida company (“Landlord,” and with its successors, the owner).", "Landlord"],
    ["“Premises” has the meaning in Exhibit A.", "Premises"],
    ["Harbor Supply Co. (each, a “Party” and together the “Parties”).", "Parties"],
    ["Bellhaven (with its affiliates, the “Buyer”) shall pay.", "Buyer"],
    ["Bellhaven Marine, LLC, hereinafter “Buyer”, and", "Buyer"],
    ["Bellhaven Marine, LLC, hereinafter referred to as the “Seller”, and", "Seller"],
    ["“Rent”: the monthly amount in Exhibit B.", "Rent"],
    ["“Rent” or “Rents” means all sums due.", "Rent"],
    ["“Rent” or “Rents” means all sums due.", "Rents"],
    ["“Rent” as used herein means all sums due.", "Rent"],
    ["“Rent” (as adjusted) means all sums due.", "Rent"],
    ["‘Rent’ means all sums due.", "Rent"],
    ["“Co-Tenant” means Harbor Supply Co.", "Co-Tenant"],
  ])("is defined in %s", (text, term) => expect(definesTerm(text, term)).toBe(true));

  it.each([
    ["The sign shall read “Open” on weekdays.", "Open"],
    ["Rent means the amounts in Section 4.", "Rent"],
    ["“Base Rent” means $14,800 a month.", "Rent"],
    ["Tenant shall pay it (as “Rent” is defined above).", "Rent"],
    ["The late charge (it is not part of “Rent”) is $50.", "Rent"],
    ["All property (other than the “Excluded Assets”) is sold.", "Excluded Assets"],
  ])("isn't in %s", (text, term) => expect(definesTerm(text, term)).toBe(false));

  it("is counted where it's used, whole words only, its plural and possessive too", () => {
    const all = passages("“Tenant” means Bellhaven.", "Tenant shall pay. The Tenant’s guests and other Tenants follow the rules.", "Subtenant and tenants of others are not counted.");
    expect(usesOf("Tenant", all, [all[0]!])).toBe(3);
    expect(placesOf("Tenant", all).map((p) => p.index)).toEqual([0, 1]);
  });

  it("is never used when only its definition has it", () => {
    const all = passages("“Hazardous Materials” means anything a law calls hazardous.", "The rest of the lease.");
    expect(usesOf("Hazardous Materials", all, [all[0]!])).toBe(0);
  });

  it("is one definition when another place only points to it", () => {
    const all = passages("“Rent” has the meaning set forth in Section 4.1.", "Base Rent and Additional Rent (together, “Rent”).", "“Term” is defined in Section 2.");
    expect(definersOf("Rent", all).map((p) => p.index)).toEqual([1]);
    expect(definersOf("Term", all).map((p) => p.index)).toEqual([2]);
    expect(definersOf("Rent", passages("“Rent” means one sum.", "“Rent” means another.")).map((p) => p.index)).toEqual([0, 1]);
    expect(definitionIn("“Rent” has the meaning set forth in Section 4.1.", "Rent")).toMatchObject({ weak: true });
  });

  it("can be a row of a table, the term in one cell and what it means in the next", () => {
    const cell = (index: number, text: string, column: number): DocPassage => ({ index, kind: "text", label: null, text, runs: [{ text }], notes: [], cell: { table: 1, row: 1, column } });
    expect(definersOf("Rent", [cell(0, "“Rent”", 1), cell(1, "All sums due", 2)])).toHaveLength(1);
    expect(definersOf("Rent", [cell(0, "Rent", 1), cell(1, "$500", 2)])).toEqual([]);
  });

  it.each([
    ["Subsidiary", "“Subsidiary” means a company Buyer owns.", ["The Subsidiaries sign. No Subsidiaries are sold."], [], 2],
    ["Party", "Each a “Party” (together the “Parties”; each, a “Party”).", ["The Parties agree. The Parties sign."], [], 2],
    ["Business Days", "“Business Days” means weekdays.", ["Within one Business Day, or the next Business Day."], [], 2],
    ["Services", "“Services” means the work in Exhibit A.", ["Each Service is billed."], [], 1],
    ["Warranties", "“Warranties” means those in Section 9.", ["ALL OTHER WARRANTIES ARE EXCLUDED."], [], 1],
    ["Rent", "“Rent” means all sums due.", ["Base Rent is due. Base Rent rises. Base Rent ends."], ["Base Rent"], 0],
    ["Lease", "This office lease (the “Lease”).", ["Each Lease Year, and the Lease Term."], ["Lease Year", "Lease Term"], 0],
    ["Lease", "This Lease Agreement (the “Lease”) is made today.", ["Nothing else."], [], 0],
    ["Co-Tenant", "“Co-Tenant” means Harbor Supply Co.", ["Co-Tenant shall pay."], [], 1],
    ["Lease", "“Lease” means this lease.", ["Two Leases, and the Lease’s term."], [], 2],
  ])("%s is counted in one number or another, in capitals, and not inside a longer term", (term, first, rest, others, uses) => {
    const all = passages(first, ...rest);
    expect(usesOf(term, all, definersOf(term, all), others)).toBe(uses);
  });

  it("isn't used by a heading that only names it", () => {
    const all = passagesOf(doc(para("“Security Deposit” means $5,000."), heading(1, "Security Deposit")));
    expect(usesOf("Security Deposit", all, [all[0]!])).toBe(0);
  });

  it("is read as the document stands, whatever is suggested", () => {
    const all = [suggested(0, "“Tenant” means Bellhaven."), suggested(1, "[-Lessee][+Tenant] shall pay, and [-Lessee][+Tenant] shall insure. Tenant shall sign.")];
    expect(usesOf("Tenant", all, [all[0]!])).toBe(1);
    expect(placesOf("Lessee", all).map((p) => p.index)).toEqual([1]);
    expect(definersOf("Rent", [suggested(0, "[+“Rent” means all sums due.]")])).toEqual([]);
  });

  it("can have signs in it that mean something in a pattern", () => {
    const all = passages("“R&D (Phase 1)” means the first phase.", "R&D (Phase 1) ends in June.");
    expect(usesOf("R&D (Phase 1)", all, [all[0]!])).toBe(1);
  });
});

describe("written dates", () => {
  it.each([
    ["on March 3, 2026", ["2026-03-03"]],
    ["on Sept. 9th, 2026", ["2026-09-09"]],
    ["the 1st day of June, 2026", ["2026-06-01"]],
    ["15 January 2027", ["2027-01-15"]],
    ["2026-12-31 and 1/2/2027", ["2026-12-31", "2027-01-02"]],
    ["from May 1, 2026 to April 30, 2027", ["2026-05-01", "2027-04-30"]],
    ["February 30, 2026", []],
    ["thirty days after closing", []],
    ["March 2026", []],
    ["Section 4.12.2026", []],
  ])("in %s", (text, days) => expect(writtenDays(text)).toEqual(days));
});

describe("the day a date is", () => {
  const named = (words: string, text = `It is so ${words}, as agreed.`) => dayNamed(words, text);
  it.each(["April 30, 2031", "on April 30, 2031", "no later than April 30, 2031", "on or before April 30, 2031", "by Wednesday, April 30, 2031 at 5:00 p.m.", "through April 30, 2031", "effective as of April 30, 2031"])("is read from %s", (words) => expect(named(words)).toBe("2031-04-30"));
  it.each([
    "at least 180 days before April 30, 2031",
    "within thirty (30) days after April 30, 2031",
    "the first anniversary of April 30, 2031",
    "from March 3 to April 30, 2031",
    "from March 3, 2031 to April 30, 2031",
    "before April 30, 2031",
    "thirty days after closing",
  ])("isn't said for %s, which has to be worked out", (words) => expect(named(words)).toBeNull());
  it("isn't said for a date the text counts from, when only the date itself is given", () => {
    expect(named("April 30, 2031", "Notice is due at least 180 days before April 30, 2031.")).toBeNull();
    expect(named("April 30, 2031", "Notice is due before April 30, 2031.")).toBeNull();
    expect(named("April 30, 2031", "Notice is due on or before April 30, 2031.")).toBe("2031-04-30");
    expect(named("April 30, 2031", "The last day of the term is April 30, 2031.")).toBe("2031-04-30");
  });
});

describe("what changed between two versions", () => {
  /** What a reader is told of each, without what the server keeps for its own checks. */
  const told = (changes: ReadChange[] | null) => changes!.map(({ then: _then, now: _now, ...change }) => change);

  const before = passagesOf(doc(heading(1, "Rent"), para("Base Rent is $14,800 a month."), para("Rent is due on the first of the month."), para("Tenant may keep one dog on the Premises.")));

  it("is nothing when the words are the same", () => expect(changesBetween(before, before)).toEqual([]));

  it("is a paragraph reworded, one added and one taken out, each with its place now", () => {
    const now = passagesOf(doc(heading(1, "Rent"), para("Base Rent is $15,250 a month."), para("Rent is due on the first of the month."), para("Late payments bear interest at six percent.")));
    expect(told(changesBetween(before, now))).toEqual([
      { n: 1, before: "Base Rent is $14,800 a month.", after: "Base Rent is $15,250 a month.", label: null, at: { index: 1, label: null, text: "Base Rent is $15,250 a month." } },
      { n: 2, before: null, after: "Late payments bear interest at six percent.", label: null, at: { index: 3, label: null, text: "Late payments bear interest at six percent." } },
      { n: 3, before: "Tenant may keep one dog on the Premises.", after: null, label: null, at: { index: 3, label: null, text: "Late payments bear interest at six percent." } },
    ]);
  });

  it("points to what follows a paragraph taken out", () => {
    const now = passagesOf(doc(heading(1, "Rent"), para("Rent is due on the first of the month."), para("Tenant may keep one dog on the Premises.")));
    expect(changesBetween(before, now)).toMatchObject([{ before: "Base Rent is $14,800 a month.", after: null, at: { index: 1 } }]);
  });

  it("reads a document emptied, and one written from nothing", () => {
    expect(changesBetween(before, [])).toHaveLength(4);
    expect(changesBetween(before, [])!.every((c) => c.after === null && c.at === null)).toBe(true);
    expect(changesBetween([], before)!.map((c) => c.after)).toEqual(before.map((p) => p.text));
  });

  it("pairs a paragraph with the one it rewords, and says which was taken out", () => {
    const then = passages("Tenant shall pay Landlord the Rent on the first day of each month.", "Tenant shall pay Landlord the late charge on demand.");
    const now = passages("Tenant shall pay Landlord the late charge on written demand.");
    expect(told(changesBetween(then, now))).toMatchObject([
      { before: "Tenant shall pay Landlord the Rent on the first day of each month.", after: null },
      { before: "Tenant shall pay Landlord the late charge on demand.", after: "Tenant shall pay Landlord the late charge on written demand." },
    ]);
  });

  it("sees a suggestion made, taken up and turned down", () => {
    const [asked, taken, plain] = [[suggested(0, "Tenant may [+not ]assign this Lease.")], passages("Tenant may not assign this Lease."), passages("Tenant may assign this Lease.")];
    expect(told(changesBetween(asked, taken))).toMatchObject([{ before: "Tenant may assign this Lease.", after: "Tenant may not assign this Lease." }]);
    expect(told(changesBetween(asked, plain))).toMatchObject([{ before: "Tenant may assign this Lease.", after: "Tenant may assign this Lease." }]);
    expect(changesBetween(plain, asked)).toMatchObject([{ now: { runs: [{}, { text: "not ", change: "added" }, {}] } }]);
    expect(changesBetween(asked, asked)).toEqual([]);
  });

  it("has a footnote's own words, before and now", () => {
    const [then, now] = ["January 31", "March 31"].map((day) => passagesOf(doc(para("The Lease ends in April.", footnote(`Unless renewed by ${day}.`)))));
    expect(told(changesBetween(then!, now!))).toMatchObject([{ before: "The Lease ends in April. Unless renewed by January 31.", after: "The Lease ends in April. Unless renewed by March 31." }]);
  });

  it("says a paragraph was moved, and names a cell by its row and column", () => {
    const [a, b, c] = ["Rent is due monthly.", "Tenant may keep a dog.", "Landlord keeps the roof in repair."];
    expect(told(changesBetween(passages(a, b, c), passages(b, c, a)))).toEqual([{ n: 1, before: a, after: a, moved: true, label: null, at: { index: 2, label: null, text: a } }]);
    const row = (rent: string) => [["Suite", "Monthly rent"], ["410", rent]].flatMap((cells, r) => cells.map((text, k): DocPassage => ({ index: r * 2 + k, kind: "text", label: null, text, runs: [{ text }], notes: [], cell: { table: 1, row: r + 1, column: k + 1 } })));
    expect(told(changesBetween(row("$15,200"), row("$16,900")))).toMatchObject([{ before: "$15,200", after: "$16,900", cell: "410, Monthly rent" }]);
  });

  it("stops at once when more changed than it goes through", () => {
    const many = (word: string, n: number) => passages(...Array.from({ length: n }, (_, i) => `${word} ${i} shall pay ${word} ${i + 1} on the first day of month ${i}.`));
    const from = performance.now();
    expect(changesBetween(many("Tenant", 1_000), many("Buyer", 1_000))).toBeNull();
    expect(performance.now() - from).toBeLessThan(2_000);
    expect(changesBetween([], many("Tenant", CHANGES_MAX))).toHaveLength(CHANGES_MAX);
    expect(changesBetween([], many("Tenant", CHANGES_MAX + 1))).toBeNull();
  });
});

describe("one word in place of another", () => {
  it("keeps the form each is in, and the article before it", () => {
    const text = "The Lessee pays. LESSEE'S goods, Lessees' goods, a Lessee, and Lessee Parties.";
    const now = (instead: string) => insteadOf("Lessee", instead, text, ["Lessee Parties"])!.map((p) => `${text.slice(p.from, p.to)}→${p.now}`);
    expect(now("Tenant")).toEqual(["Lessee→Tenant", "LESSEE'S→TENANT'S", "Lessees'→Tenants'", "Lessee→Tenant"]);
    expect(now("Owner").at(-1)).toBe("a Lessee→an Owner");
    // A line in capitals keeps to them.
    expect(insteadOf("Lessee", "Owner", "A LESSEE'S DUTIES")!.map((p) => p.now)).toEqual(["AN OWNER'S"]);
    expect(insteadOf("Lessee", "Owner", "A Lessee pays.")!.map((p) => p.now)).toEqual(["An Owner"]);
    expect(insteadOf("Services", "Work", "One Service.")).toBeNull();
    expect(insteadOf("Lessee", "Tenant", "Nothing here.")).toEqual([]);
  });
});
