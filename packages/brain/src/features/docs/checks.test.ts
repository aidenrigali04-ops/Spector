import { passagesOf, type DocJSON } from "@spector/core/docs";
import { doc, footnote, heading, numbered, para, plainPassage } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { notIn, notInPassages, quotesIn } from "./checks";
import { writtenNumbers } from "./numbers";

const marked = (text: string, type: "insertion" | "deletion"): DocJSON => ({ type: "text", text, marks: [{ type, attrs: { id: "s1" } }] });
const values = (text: string) => writtenNumbers(text).map((n) => n.value);

describe("numbers", () => {
  it("are read by value, in figures and in words", () => {
    expect(values("$14,800.00, 1.5% and $2 million")).toEqual([14800, 1.5, 2_000_000]);
    expect(values("thirty days, twenty-four, twenty four, Forty‑five")).toEqual([30, 24, 24, 45]);
    expect(values("one hundred eighty (180) days, one hundred and five, two thousand five hundred")).toEqual([180, 180, 105, 2500]);
    expect(values("the thirty-sixth month, the 36th, the twentieth")).toEqual([36, 36, 20]);
  });
  it("stay apart when they aren't one number, and aren't read inside words", () => {
    expect(values("two and three, five ten, the third thirty-day period")).toEqual([2, 3, 5, 10, 3, 30]);
    expect(values("someone often attended a height in 4.2.1")).toEqual([4.2]);
  });
  it("keep how they're written, and where", () => {
    const text = "within sixty days";
    expect(writtenNumbers(text)).toEqual([{ value: 60, written: "sixty", end: text.indexOf(" days"), words: true }]);
  });
});

describe("what a point says that its passages don't", () => {
  const LEASE = passagesOf(
    doc(
      heading(1, "Early Exit"),
      numbered(["Rent is $14,800 a month.", "Tenant may leave on thirty days' written notice, after two years.", "Neither party is liable for gross negligence."]),
      para("The fee is ", marked("$4,200", "deletion"), marked("$4,600", "insertion"), " a month.", footnote("From March 15.")),
    ),
  );
  const at = (...n: number[]) => LEASE.filter((p) => n.includes(p.index));
  const check = (point: string, ...n: number[]) => notInPassages(point, at(...n), LEASE);

  it("is nothing when the number is there, however either writes it", () => {
    for (const point of ["$14800.00 a month", "Rent is fourteen thousand eight hundred dollars"]) expect(check(point, 1)).toEqual([]);
    for (const point of ["30 days", "thirty (30) days", "a 30-day notice", "a thirty-day notice", "2 years", "the second year"]) expect(check(point, 2)).toEqual([]);
  });

  it("is a number that's wrong, in figures or in words", () => {
    expect(check("3 days, or 13", 2)).toEqual(["3", "13"]);
    expect(check("Sixty days' notice", 2)).toEqual(["Sixty"]);
    expect(check("after five years", 2)).toEqual(["five"]);
    expect(check("after one year", 2)).toEqual(["one"]);
    expect(check("ten business days", 2)).toEqual(["ten"]);
  });

  it("isn't the answer's own small counts", () => {
    expect(check("There are three ways out, and one of them needs notice.", 2)).toEqual([]);
  });

  it("takes a place in the document from its numbering, never an amount from it", () => {
    expect(LEASE[1]!.label).toBe("1.");
    expect(check("Section 2 gives 30 days", 2)).toEqual([]);
    expect(check("Sections 1 and 3, and § 2", 2)).toEqual([]);
    expect(check("Section 9 gives 30 days", 2)).toEqual(["9"]);
    // Item 1 is about the rent: its "1." isn't one day.
    expect(check("due in 1 day", 1)).toEqual(["1"]);
  });

  it("counts what's only suggested when the point says it is", () => {
    expect(check("The fee is $4,200 a month.", 4)).toEqual([]);
    expect(check("The fee is $4,600 a month.", 4)).toEqual(["4,600"]);
    expect(check("The fee is $4,200, with a suggested change to $4,600, from March 15.", 4)).toEqual([]);
    expect(check("“The fee is $4,600 a month”", 4)).toHaveLength(2);
    expect(notInPassages("The fee is $4,600 a month.", at(4), LEASE, { suggested: true })).toEqual([]);
  });

  it("is a day in another month, though the number is there", () => {
    expect(check("from March 15", 4)).toEqual([]);
    expect(check("from the 15th day of March", 4)).toEqual([]);
    expect(check("from May 15, 2027", 4)).toEqual(["May 15", "2027"]);
    const dates = [plainPassage(0, "Comments are due Fri, Jan 8, 2027. The hearing is 6/5/2027, and trial runs June 14-16 (filed 2026-12-04).")];
    for (const point of ["due January 8, 2027", "on 8 January 2027", "heard June 5, 2027", "trial from June 14 to 16", "trial ends on June 16", "filed December 4, 2026", "due 1/8/2027"]) expect(notInPassages(point, dates)).toEqual([]);
    expect(notInPassages("due June 8, 2027", dates)).toEqual(["June 8"]);
    expect(notInPassages("June 14 and 5", dates)).toEqual([]);
    expect(notInPassages("June 14 or 8", dates)).toEqual(["June 8"]);
    expect(notInPassages("June 5, 14 and 16", dates)).toEqual([]);
    // A time, or a count, after a day isn't another day.
    expect(notInPassages("On Dec 28, 3 motions were filed.", [plainPassage(0, "Three motions, all 3 filed.", null), plainPassage(1, "Sam, Mon, Dec 28, 2:14 PM: done")])).toEqual([]);
    // The verb isn't a month.
    expect(notInPassages("They may 14 days later", [plainPassage(0, "After 14 days they may leave.")])).toEqual([]);
  });

  it("is a day a rewrite moved to another month", () => {
    expect(notIn("Due March 5, 2027.", "Due June 5, 2027.")).toEqual(["March 5"]);
    expect(notIn("Due March 5, 2027.", "Due on the 5th of March 2027.")).toEqual([]);
    expect(notIn("Due March 7, 2027.", "Due June 5, 2027.")).toEqual(["7"]);
  });

  it("is quoted words that aren't there, however few", () => {
    expect(quotesIn("“on written notice,” and \"rent.\"")).toEqual(["on written notice", "rent"]);
    expect(check("on “thirty days' written notice,” in writing", 2)).toEqual([]);
    expect(check("It covers “willful misconduct”.", 3)).toEqual(["“willful misconduct”"]);
    expect(check("“Tenant may leave … after two years”", 2)).toEqual([]);
    // A heading is named by what it's called, wherever the passage is.
    expect(check("Under “Early Exit,” the tenant may leave.", 2)).toEqual([]);
  });
});

describe("passages of something that isn't a document", () => {
  it("are checked the same way", () => {
    const messages = [plainPassage(0, "Can we move the hearing to May 14?", "Sam, 9:02"), plainPassage(1, "The filing fee is $435.", "Dana, 9:05")];
    expect(notInPassages("The filing fee is $435.", [messages[1]!], messages)).toEqual([]);
    expect(notInPassages("The filing fee is $453.", [messages[1]!], messages)).toEqual(["453"]);
    expect(notInPassages("Sam asked to \"cancel the hearing\".", [messages[0]!], messages)).toEqual(["“cancel the hearing”"]);
  });
});
