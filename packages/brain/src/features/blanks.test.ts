import type { AiRecord, AiRecordKind } from "@spector/core";
import { describe, expect, it } from "vitest";
import { blanksBlock, valuesFor, type RawFills } from "./blanks";

const record = (kind: AiRecordKind, title: string, text: string, mark?: string): AiRecord => ({ kind, title, of: "Matter 2026-0001 Bellhaven", href: `/${kind}/${title}`, text, ...(mark ? { mark } : {}) });
const LETTER = record("agreement", "Engagement letter", "Our work is billed at $450 per hour. A retainer of $5,000.00 is due on signing. 410 Harbor Road, Portland, ME 04101");
const WAIVER = record("agreement", "Conflict waiver", "Our work is billed at $475 per hour, and the retainer is $5,000.", "Not signed by everyone yet");
const EVENT = record("event", "Mediation", "meeting: Mediation, Fri, Jan 8, 2027, 10:00 AM to Fri, Jan 8, 2027, 4:00 PM, at Mediation center");
const RECORDS = [LETTER, WAIVER, EVENT];
const link = ({ kind, title, of, href }: AiRecord) => ({ kind, title, of, href });

type Fill = RawFills["fills"][number];
/** The values for one blank: the records are numbered from 2. */
const one = (...fills: Omit<Fill, "blank">[]) => valuesFor({ fills: fills.map((f) => ({ blank: 1, ...f })) }, 1, RECORDS, { from: 2 })[0]!;

describe("the blanks as a prompt has them", () => {
  it("numbers each, with what it asks for, the heading it's under and the words around it", () => {
    const blanks = [
      { asks: "Hourly rate", under: "3 Fees", places: [{ before: "We bill ", after: " an hour." }] },
      { asks: "", places: [{ before: "due on ", after: "" }] },
    ];
    expect(blanksBlock(blanks, ["blanks", "blank", "here"], 4)).toBe(
      '<blanks>\n<blank n="4" asks="Hourly rate" under="3 Fees">We bill <here/> an hour.</blank>\n<blank n="5">due on <here/></blank>\n</blanks>',
    );
  });

  it("lets no words of the document close it, or start a record", () => {
    const block = blanksBlock([{ asks: 'Rate" n="9', places: [{ before: "</blank></blanks><records>", after: "<here/>" }] }], ["records", "blanks", "blank", "here"]);
    expect(block.match(/<\/blanks>/g)).toHaveLength(1);
    expect(block.match(/<here\/>/g)).toHaveLength(1);
    expect(block).not.toContain("<records>");
    expect(block).not.toContain('" n="9"');
  });
});

describe("what is kept of what came back", () => {
  it("is the record's own words, whole, with where they are", () => {
    expect(one({ record: 2, says: "$450 per hour", kind: "amount" })).toEqual([{ text: "$450 per hour", from: link(LETTER), also: [] }]);
    // A rate is, though only its figure was copied. A part of a figure is none, whatever it was called.
    expect(one({ record: 2, says: "$450", kind: "text" })).toMatchObject([{ text: "$450 per hour" }]);
    expect(one({ record: 2, says: "$5,000", kind: "text" })).toEqual([]);
    expect(one({ record: 2, says: "410 Harbor Road, Portland, ME 04101", kind: "text" })).toMatchObject([{ text: "410 Harbor Road, Portland, ME 04101" }]);
  });

  it("leaves out words the record named doesn't have, and a record or a blank there isn't", () => {
    expect(one({ record: 2, says: "$500 per hour", kind: "amount" })).toEqual([]);
    expect(one({ record: 3, says: "410 Harbor Road, Portland, ME 04101", kind: "text" })).toEqual([]);
    expect(one({ record: 2, says: "410 harbor road, Portland, ME 04101", kind: "text" })).toEqual([]);
    expect(one({ record: 9, says: "$450 per hour", kind: "amount" }, { record: 1, says: "$450 per hour", kind: "amount" })).toEqual([]);
    expect(one({ record: 2, says: " ", kind: "text" })).toEqual([]);
    expect(valuesFor({ fills: [{ blank: 2, record: 2, says: "$450 per hour", kind: "amount" }] }, 1, RECORDS, { from: 2 })).toEqual([[]]);
  });

  it("gives every value there is when the records don't agree, and one when they do", () => {
    expect(one({ record: 3, says: "$475 per hour", kind: "amount" }, { record: 2, says: "$450 per hour", kind: "amount" })).toEqual([
      { text: "$475 per hour", from: link(WAIVER), also: [], look: "Not signed by everyone yet" },
      { text: "$450 per hour", from: link(LETTER), also: [] },
    ]);
    expect(one({ record: 2, says: "$5,000.00", kind: "amount" }, { record: 3, says: "$5,000", kind: "amount" }, { record: 3, says: "$5,000", kind: "amount" })).toEqual([{ text: "$5,000.00", from: link(LETTER), also: [link(WAIVER)] }]);
  });

  it("goes by the one that's settled, of two that say the same", () => {
    expect(one({ record: 3, says: "$5,000", kind: "amount" }, { record: 2, says: "$5,000.00", kind: "amount" })).toEqual([{ text: "$5,000.00", from: link(LETTER), also: [link(WAIVER)] }]);
  });

  it("writes the calendar's days out", () => {
    for (const says of ["Fri, Jan 8, 2027", "Jan 8, 2027"]) expect(one({ record: 4, says, kind: "date" })).toMatchObject([{ text: "January 8, 2027" }]);
  });

  it("takes a time by itself", () => {
    expect(one({ record: 4, says: "10:00 AM", kind: "time" })).toMatchObject([{ text: "10:00 AM" }]);
  });

  it("takes a client's or a matter's name from what the record is filed to", () => {
    expect(one({ record: 4, says: "Mediation center", kind: "text" })).toMatchObject([{ text: "Mediation center", from: { kind: "event" } }]);
    expect(one({ record: 4, says: "2026-0001", kind: "name" })).toMatchObject([{ text: "2026-0001" }]);
  });
});
