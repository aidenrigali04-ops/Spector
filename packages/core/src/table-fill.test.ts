import { describe, expect, it } from "vitest";
import { inItsWords, pagesSaid, unitLost, unitsAsked, unitsGiven } from "./table-fill";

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

describe("the unit of a number", () => {
  it.each([
    ["Interest owed in dollars", "dollar"],
    ["What is the fee, in US dollars?", "dollar"],
    ["Deposit ($)", "dollar"],
    ["What percentage of the shares is sold?", "percent"],
    ["Late fee (%)", "percent"],
    ["How many business days are there to cure?", "business day"],
    ["What is the term, in years?", "year"],
    ["What is the late charge (% or $)?", "percent,dollar"],
    ["What is the late charge, as a percentage or a dollar amount?", "percent,dollar"],
    ["How long is the notice (days/months)?", "day,month"],
    ["What is the term in months or years?", "month,year"],
    // Not what the number is asked in.
    ["What is the fee for the first year?", ""],
    ["What is the base rent in year 2?", ""],
    ["What is the base rent in years two and three?", ""],
    ["What is the rent in month-to-month holdover?", ""],
    ["How much percentage rent was paid?", ""],
    ["How is an invoice over $500 paid?", ""],
    ["How long is the notice?", ""],
  ])("asked for by %j", (question, units) => expect([...unitsAsked(question)].join()).toBe(units));

  it.each([
    ["5%", "percent"],
    ["six per cent", "percent"],
    ["50 bps", "basis point"],
    ["$14,200 per month", "dollar"],
    ["€500", "euro"],
    ["thirty (30) days", "day"],
    ["6% a year", "percent"],
    ["30", ""],
  ])("given by %j", (words, units) => expect([...unitsGiven(words)].join()).toBe(units));

  it("is said to be lost where the question doesn't say it, and the passage does", () => {
    expect(unitLost("How long is the notice?", "2", "on two months' written notice")).toBe("month");
    expect(unitLost("How long is the notice?", "30", "On thirty (30) days’ notice, or sixty (60) months later")).toBe("day");
    expect(unitLost("What is the late fee?", "5", "A late payment bears a fee of 5% of what is due after 10 days.")).toBe("percent");
    expect(unitLost("What is the price?", "1250", "The price is €1,250.")).toBe("euro");
    expect(unitLost("How long is the notice?", "2", "on two (2) full months' notice")).toBe("month");
    // The question names another.
    expect(unitLost("How many days are there to cure?", "10", "within ten (10) business days")).toBe("business day");
    expect(unitLost("What is the fee, in dollars?", "5", "a fee of 5 per cent")).toBe("percent");
    // It's said by the question, or it's dollars.
    expect(unitLost("How many days of notice?", "30", "thirty (30) days")).toBeNull();
    expect(unitLost("What is the interest rate?", "6", "at 6% a year")).toBeNull();
    expect(unitLost("Lease term, years", "5", "for five (5) years")).toBeNull();
    expect(unitLost("What is the rent?", "14200", "Rent is $14,200 a month, due in 5 days.")).toBeNull();
    // There's none, or no telling.
    expect(unitLost("How many partners?", "4", "The 4 partners share 30 days of leave.")).toBeNull();
    expect(unitLost("How long is it?", "5", "A fee of 5% after 5 days.")).toBeNull();
    expect(unitLost("How long is it?", "5", "for five months, or five days")).toBeNull();
    // Another number's unit isn't this one's.
    expect(unitLost("Number of renewal terms?", "2", "two renewal terms of five years each")).toBeNull();
    expect(unitLost("How long is it?", "4", "for twenty-four months")).toBeNull();
    expect(unitLost("How long is it?", "24", "for twenty-four months")).toBe("month");
    expect(unitLost("How long is it?", "2", "two months, or ten days")).toBe("month");
    expect(unitLost("How much is it?", "2000000", "2 million euros for two years")).toBeNull();
  });
});
