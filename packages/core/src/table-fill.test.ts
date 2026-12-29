import { describe, expect, it } from "vitest";
import { inItsWords, pagesSaid } from "./table-fill";

describe("pages, as a sentence has them", () => {
  it.each([
    [[], ""],
    [[4], "4"],
    [[1, 2], "1 and 2"],
    [Array.from({ length: 40 }, (_, i) => i + 1), "1 to 40"],
    [[12, 3, 7, 9, 10, 11, 3], "3, 7 and 9 to 12"],
    [[1, 2, 5, 6, 7], "1, 2 and 5 to 7"],
  ])("%j", (pages, said) => expect(pagesSaid(pages)).toBe(said));
});

describe("whether a passage gives the answer in its own words", () => {
  it("looks for a choice as it's written, whatever its capitals and marks", () => {
    expect(inItsWords("choice", "Delaware", "governed by the laws of the State of DELAWARE.")).toBe(true);
    expect(inItsWords("choice", "Non-exclusive", "a non‑exclusive license")).toBe(true);
    expect(inItsWords("choice", "With consent", "may not be assigned without prior written consent")).toBe(false);
    expect(inItsWords("choice", "York", "Yorkshire law")).toBe(false);
  });

  it("wants something that says no for a no", () => {
    for (const passage of ["This Agreement may not be assigned.", "Neither party may assign.", "on a non-exclusive basis", "The Tenant doesn’t pay costs.", "Assignment is prohibited."]) expect(inItsWords("yes_no", "no", passage)).toBe(true);
    for (const passage of ["The rent is $3,000 a month.", "Notice is given in writing."]) expect(inItsWords("yes_no", "no", passage)).toBe(false);
    expect(inItsWords("yes_no", "yes", "The rent is $3,000 a month.")).toBe(true);
  });

  it("takes no answer that turns its passage round", () => {
    const NO = "Tenant shall not assign this Lease without consent.";
    expect(inItsWords("yes_no", "yes", "Tenant shall not assign this Lease.")).toBe(false);
    expect(inItsWords("yes_no", "yes", "Tenant may assign this Lease.")).toBe(true);
    expect(inItsWords("text", "Tenant may assign this Lease", NO)).toBe(false);
    expect(inItsWords("text", "Tenant may not assign without consent", NO)).toBe(true);
    expect(inItsWords("text", "Tenant may not assign this Lease", "Tenant may assign this Lease.")).toBe(false);
    expect(inItsWords("choice", "Permitted", "Assignment is not permitted.")).toBe(false);
    expect(inItsWords("choice", "Prohibited", "Assignment is prohibited.")).toBe(true);
    for (const passage of ["This is a non-mutual agreement.", "This is a non‑mutual agreement."]) expect(inItsWords("choice", "Mutual", passage)).toBe(false);
    expect(inItsWords("yes_no", "yes", "The license is nonexclusive.")).toBe(false);
  });

  it("isn't put off by a set phrase with a not in it", () => {
    expect(inItsWords("choice", "Delaware", "governed by the laws of the State of Delaware, without regard to its conflict of laws principles")).toBe(true);
    expect(inItsWords("yes_no", "yes", "Buyer may inspect the Property on not less than two days’ notice.")).toBe(true);
    expect(inItsWords("yes_no", "no", "Buyer may inspect the Property on not less than two days’ notice.")).toBe(false);
  });

  it("asks it of no date and no number: they were read out of the passage", () => {
    for (const type of ["date", "number"] as const) expect(inItsWords(type, "2026-03-04", "not later than March 4, 2026, and not before")).toBe(true);
    expect(inItsWords("text", "March 4, 2026", "dated March 4, 2026")).toBe(true);
  });
});
