import { describe, expect, it } from "vitest";
import { chipOf, OBJ, type Sentence, type SmartChip } from "./chips";
import { buildNames } from "./names";
import { CHIPS_LIMIT, NamedReads, PART_TITLE_MAX, READS_LIMIT, readsOf, SentChips, sentChips, sentWith, type NamedRead } from "./sent";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LEASE = uuid(1);
const lease = chipOf({ kind: "document", id: LEASE, label: "Lease amendment" });
const rent = chipOf({ kind: "document", id: LEASE, label: "Lease amendment, Rent", part: "Rent" });
const numbered = (n: number) => chipOf({ kind: "document", id: uuid(100 + n), label: `Exhibit ${n}` });
/** Words and chips, in the order they were written. */
const saying = (...said: (string | SmartChip)[]): Sentence => {
  let scan = "";
  const chips: { at: number; chip: SmartChip }[] = [];
  for (const piece of said) {
    if (typeof piece !== "string") chips.push({ at: scan.length, chip: piece });
    scan += typeof piece === "string" ? piece : OBJ;
  }
  return { scan, chips };
};
const naming = (...chips: SmartChip[]) => saying(...chips.flatMap((c) => [c, " "]));
const read = (chip: SmartChip): NamedRead => ({ id: chip.id!, name: chip.label, part: chip.part });

describe("the documents a question reads", () => {
  it("are the ones it names, each once, all of one or a part of it", () => {
    expect(readsOf(naming(lease, numbered(1), lease))).toEqual([read(lease), read(numbered(1))]);
    expect(readsOf(naming(rent))).toEqual([{ id: LEASE, name: "Lease amendment, Rent", part: "Rent" }]);
    expect(readsOf(saying("What is a lien?"))).toEqual([]);
    // Nobody but a document is read.
    expect(readsOf(naming(chipOf({ kind: "matter", id: uuid(7), label: "Bellhaven lease renewal" })))).toEqual([]);
  });

  it("the whole of a document covers its parts, whichever came first", () => {
    expect(readsOf(naming(rent, lease))).toEqual([read(lease)]);
    expect(readsOf(naming(lease), [read(rent)])).toEqual([read(lease)]);
    expect(readsOf(naming(rent), [read(lease)])).toEqual([read(lease)]);
  });

  it("the last question's come first and stay where they were, so what is sent again is sent the same", () => {
    const kept = [read(numbered(1)), read(numbered(2))];
    expect(readsOf(saying("And the deposit?"), kept)).toEqual(kept);
    expect(readsOf(naming(numbered(3), numbered(2)), kept)).toEqual([...kept, read(numbered(3))]);
  });

  it("past five the oldest that isn't named again is let go; a sentence that names more keeps them all, to be told", () => {
    const kept = Array.from({ length: READS_LIMIT }, (_, i) => read(numbered(i)));
    expect(readsOf(naming(numbered(0), numbered(9)), kept).map((r) => r.name)).toEqual(["Exhibit 0", "Exhibit 2", "Exhibit 3", "Exhibit 4", "Exhibit 9"]);
    const six = Array.from({ length: READS_LIMIT + 1 }, (_, i) => numbered(i));
    expect(readsOf(naming(...six))).toHaveLength(READS_LIMIT + 1);
  });
});

describe("the names a question is sent with", () => {
  const names = buildNames([
    { kind: "person", id: "sam", name: "Sam Reyes", detail: "Attorney", member: true },
    { kind: "person", id: "marcus", name: "Marcus Hale", detail: "Primary contact" },
  ]);
  const sam = chipOf({ kind: "person", id: "sam", label: "Sam Reyes", raw: "sam" });
  const marcus = chipOf({ kind: "person", id: "marcus", label: "Marcus Hale", raw: "marcus" });

  it("stand where they read in the message, a colleague marked as one, without the words they were made from", () => {
    const sent = sentChips(saying("Email ", sam, " and ", marcus), names);
    expect(sent).toEqual([
      { kind: "person", id: "sam", label: "Sam Reyes", date: null, time: null, part: null, at: 6, member: true },
      { kind: "person", id: "marcus", label: "Marcus Hale", date: null, time: null, part: null, at: 20 },
    ]);
    expect(SentChips.safeParse(sent).success).toBe(true);
  });

  it("one the server wouldn't take stays as its words, and no more go than a message keeps", () => {
    const long = chipOf({ kind: "case", label: "x".repeat(601) });
    expect(sentChips(saying(long, " ", sam), names).map((c) => c.label)).toEqual(["Sam Reyes"]);
    expect(sentChips(naming(...Array.from({ length: CHIPS_LIMIT + 3 }, () => sam)), names)).toHaveLength(CHIPS_LIMIT);
  });
});

describe("what a stored question gives back", () => {
  const chips = [{ kind: "client", id: "c1", label: "Bellhaven", date: null, time: null, part: null, at: 0 }];
  const reads = [read(lease)];

  it("is its names, what it read and that a text was wanted, each left out when there is none", () => {
    expect(sentWith({ chips, reads, writes: true })).toEqual({ chips, reads, writes: true });
    expect(sentWith({})).toEqual({});
    expect(sentWith({ chips: [], reads: [], writes: false })).toEqual({});
  });

  it("anything in another shape is dropped, never drawn or read", () => {
    expect(sentWith({ chips: "Bellhaven", reads: { id: LEASE }, writes: "true" })).toEqual({});
    expect(sentWith({ chips: [{ ...chips[0], href: "https://example.com" }], reads: [{ id: "../secrets", name: "x", part: null }] })).toEqual({});
    expect(sentWith({ chips: [{ ...chips[0], at: -1 }], reads })).toEqual({ reads });
  });

  it("reads no more than five, by the documents' own ids, and no part named by a paragraph", () => {
    expect(NamedReads.safeParse(Array.from({ length: READS_LIMIT }, (_, i) => read(numbered(i)))).success).toBe(true);
    expect(NamedReads.safeParse(Array.from({ length: READS_LIMIT + 1 }, (_, i) => read(numbered(i)))).success).toBe(false);
    expect(NamedReads.safeParse([{ ...read(rent), part: "x".repeat(PART_TITLE_MAX + 1) }]).success).toBe(false);
  });
});
