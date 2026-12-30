import { describe, expect, it } from "vitest";
import { datesWritten, documentDates, sentenceAt } from "./document-dates";

/** A letter of December 12, 2026. */
const AFTER = "2026-12-12";
const read = (text: string) => datesWritten(text, AFTER).map((d) => [text.slice(d.start, d.end), d.date, ...(d.doubt ? [d.doubt] : [])]);
const days = (text: string) => datesWritten(text, AFTER).map((d) => d.date);

describe("the dates written in a text", () => {
  it("reads the ways a court and a lawyer write one", () => {
    for (const written of ["March 4, 2027", "MARCH 4, 2027", "Mar. 4, 2027", "March 4th, 2027", "March 4 2027", "March 4,2027", "March\n4, 2027", "Mar 4, '27", "4 March 2027", "4th day of March, 2027", "Thurs., Mar. 4, 2027", "Thursday, the 4th day of March, 2027", "3/4/2027", "03/04/27", "3-4-2027", "2027-03-04"])
      expect(read(`Discovery closes on or before ${written}.`)).toEqual([[written, "2027-03-04"]]);
  });

  it("reads every day of a list or a span, with the year said once", () => {
    expect(read("Hearings on March 4 and 11, 2027.")).toEqual([
      ["March 4", "2027-03-04"],
      ["11, 2027", "2027-03-11"],
    ]);
    expect(days("Hearings on March 4, 11, and 18, 2027.")).toEqual(["2027-03-04", "2027-03-11", "2027-03-18"]);
    expect(days("Trial runs March 4–6, 2027.")).toEqual(["2027-03-04", "2027-03-06"]);
    expect(days("From March 4 to April 6, 2027.")).toEqual(["2027-03-04", "2027-04-06"]);
    expect(days("Closed December 28 to January 4, 2027.")).toEqual(["2026-12-28", "2027-01-04"]);
  });

  it("puts a date with no year after the document's own, and says so", () => {
    expect(read("Please call by January 15.")).toEqual([["January 15", "2027-01-15", "no_year"]]);
    expect(read("Please call by 1/15.")).toEqual([["1/15", "2027-01-15", "no_year"]]);
    expect(read("The 12th of December.")).toEqual([["12th of December", "2026-12-12", "no_year"]]);
    expect(read("February 29")).toEqual([["February 29", "2028-02-29", "no_year"]]);
  });

  it("gives no day where none can be told", () => {
    expect(read("By the end of March 2027.")).toEqual([["March 2027", null, "no_day"]]);
    expect(read("Due February 30, 2027.")).toEqual([["February 30, 2027", null, "no_such_day"]]);
    expect(read("Due February 30.")).toEqual([["February 30", null, "no_such_day"]]);
    // The day first, as elsewhere: no American date, and no guess.
    expect(read("Due 13/4/2027.")).toEqual([["13/4/2027", null, "no_such_day"]]);
  });

  it("says when the weekday named isn't that day's", () => {
    expect(read("Trial is Monday, March 8, 2027.")).toEqual([["Monday, March 8, 2027", "2027-03-08"]]);
    expect(read("Trial is Tuesday, March 8, 2027.")).toEqual([["Tuesday, March 8, 2027", "2027-03-08", "other_weekday"]]);
  });

  it("takes an hour, a count or a number for no day", () => {
    for (const text of ["March 4 at 10 a.m.", "March 4, 10:00 a.m.", "March 4, 10 a.m.", "March 4 2:00 p.m.", "March 4 and 3 copies", "March 4 and 30 days after"]) expect([text, days(text)]).toEqual([text, ["2027-03-04"]]);
    for (const text of ["Within 14 days after service.", "Case No. 3:26-cv-04127", "Section 3.4.2027", "You may 4 times", "Rule 4 May apply", "by 1/2 of the fee", "a 3/4 inch pipe", "Call 1-800-555-1212", "555-12-2027"]) expect([text, days(text)]).toEqual([text, []]);
  });

  it("isn't held up by a page of spaces or a long run of figures", () => {
    const began = performance.now();
    for (const text of [`March 4 ${" ".repeat(50_000)}`, `March 4${", 4".repeat(20_000)}`, "Mon ".repeat(30_000), "March ".repeat(20_000)]) datesWritten(text, AFTER);
    expect(performance.now() - began).toBeLessThan(1_000);
  });
});

describe("a date's sentence", () => {
  const around = (text: string, date: string) => {
    const start = text.indexOf(date);
    const s = sentenceAt(text, start, start + date.length);
    return text.slice(s.start, s.end);
  };

  it("ends where the sentence does, and not at a short form", () => {
    const text = "1. Fact discovery closes on March 5, 2027. Motions in Hale v. Birch Logistics, Inc. are due by Mar. 12, 2027 at 5:00 p.m. and no later.\n2. The plaintiff's experts are due April 2, 2027; the defendant's, April 30, 2027.";
    expect(around(text, "March 5, 2027")).toBe("Fact discovery closes on March 5, 2027.");
    expect(around(text, "Mar. 12, 2027")).toBe("Motions in Hale v. Birch Logistics, Inc. are due by Mar. 12, 2027 at 5:00 p.m. and no later.");
    expect(around(text, "April 30, 2027")).toBe("the defendant's, April 30, 2027.");
  });

  it("goes on over a line that wraps, and takes a line of a list alone", () => {
    expect(around("The parties shall exchange their final lists of witnesses and\nexhibits by May 3, 2027, in writing.", "May 3, 2027")).toBe("The parties shall exchange their final lists of witnesses and\nexhibits by May 3, 2027, in writing.");
    expect(around("(a) Expert reports: May 3, 2027\n(b) Rebuttal reports: May 14, 2027", "May 14, 2027")).toBe("(b) Rebuttal reports: May 14, 2027");
  });

  it("has the line above where the date stands alone", () => {
    const text = "Final pretrial conference\nJune 7, 2027\nTrial\nJune 21, 2027, 9:30 a.m.";
    expect(around(text, "June 7, 2027")).toBe("Final pretrial conference\nJune 7, 2027");
    expect(around(text, "June 21, 2027")).toBe("Trial\nJune 21, 2027, 9:30 a.m.");
  });
});

describe("a document's dates", () => {
  it("has each with its page and sentence, and counts a missing year from the document's own date", () => {
    const got = documentDates(
      [
        { pageNo: 1, text: "Harrow & Lindqvist LLP\n\nDecember 12, 2026\n\nDear Ms. Okafor:" },
        { pageNo: 3, text: "Please send the signed\nauthorization by January 15." },
      ],
      "2027-06-01",
    );
    expect(got.map(({ pageNo, written, date, doubt, sentence }) => [pageNo, written, date, doubt, sentence.text])).toEqual([
      [1, "December 12, 2026", "2026-12-12", null, "Harrow & Lindqvist LLP\n\nDecember 12, 2026"],
      [3, "January 15", "2027-01-15", "no_year", "Please send the signed\nauthorization by January 15."],
    ]);
  });

  it("takes no day still to come for the document's own", () => {
    const text = "The deposition noticed for February 8 is continued to March 9, 2027.";
    expect(documentDates([{ pageNo: 1, text }], "2027-01-04").map((d) => d.date)).toEqual(["2027-02-08", "2027-03-09"]);
  });

  it("counts from today when the document has no date of its own", () => {
    expect(documentDates([{ pageNo: 1, text: "Reply by January 15." }], "2027-06-01").map((d) => d.date)).toEqual(["2028-01-15"]);
  });
});
