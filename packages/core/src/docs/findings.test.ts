import { describe, expect, it } from "vitest";
import { doc, heading, para } from "./build";
import { changesBetween, definesTerm, placesOf, usesOf, writtenDays } from "./findings";
import { passagesOf } from "./passages";

const passages = (...lines: string[]) => passagesOf(doc(...lines.map((l) => para(l))));

describe("defined terms", () => {
  it.each([
    ["“Rent” means the amounts in Section 4.", "Rent"],
    ['"Permitted Use" shall mean office use.', "Permitted Use"],
    ["This lease (the “Lease”) is made today.", "Lease"],
    ["Base Rent and Additional Rent (together, “Rent”).", "Rent"],
    ["Bellhaven Marine, LLC, a Florida company (“Landlord,” and with its successors, the owner).", "Landlord"],
    ["“Premises” has the meaning in Exhibit A.", "Premises"],
  ])("is defined in %s", (text, term) => expect(definesTerm(text, term)).toBe(true));

  it.each([
    ["The sign shall read “Open” on weekdays.", "Open"],
    ["Rent means the amounts in Section 4.", "Rent"],
    ["“Base Rent” means $14,800 a month.", "Rent"],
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

describe("what changed between two versions", () => {
  const before = passagesOf(doc(heading(1, "Rent"), para("Base Rent is $14,800 a month."), para("Rent is due on the first of the month."), para("Tenant may keep one dog on the Premises.")));

  it("is nothing when the words are the same", () => expect(changesBetween(before, before)).toEqual([]));

  it("is a paragraph reworded, one added and one taken out, each with its place now", () => {
    const now = passagesOf(doc(heading(1, "Rent"), para("Base Rent is $15,250 a month."), para("Rent is due on the first of the month."), para("Late payments bear interest at six percent.")));
    expect(changesBetween(before, now)).toEqual([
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
    expect(changesBetween(before, []).every((c) => c.after === null && c.at === null)).toBe(true);
    expect(changesBetween([], before).map((c) => c.after)).toEqual(before.map((p) => p.text));
  });
});
