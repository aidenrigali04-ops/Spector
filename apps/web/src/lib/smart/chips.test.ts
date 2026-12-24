import { describe, expect, it } from "vitest";
import { chipOf, chipped, flatText, OBJ, pageOf, partOfSentence, piecesOf, placedChips, sameMarks, sameSentence, sentenceWithout, writtenText, type Sentence } from "./chips";

const priya = chipOf({ kind: "person", id: "p1", label: "Priya Natarajan", raw: "priya" });
const memo = chipOf({ kind: "document", id: "d1", label: "Research memo", raw: "memo" });
const said: Sentence = { scan: `  Send ${OBJ} the ${OBJ} today`, chips: [{ at: 7, chip: priya }, { at: 13, chip: memo }] };

describe("the sentence", () => {
  it("reads each chip as its label", () => {
    expect(flatText(said)).toBe("  Send Priya Natarajan the Research memo today");
  });

  it("knows the words it was written with, and what was picked and never written", () => {
    expect(writtenText(said)).toBe("  Send priya the memo today");
    expect(writtenText({ scan: `Tell ${OBJ}`, chips: [{ at: 5, chip: { ...priya, raw: "" } }] })).toBe(`Tell ${OBJ}`);
  });

  it("is the same sentence with the same words and the same chips", () => {
    expect(sameSentence(said, { scan: said.scan, chips: said.chips.map((c) => ({ at: c.at, chip: { ...c.chip } })) })).toBe(true);
    expect(sameSentence(said, { ...said, scan: `${said.scan}.` })).toBe(false);
    // Another Priya, in the same place.
    expect(sameSentence(said, { ...said, chips: [{ at: 7, chip: { ...priya, id: "p2" } }, said.chips[1]!] })).toBe(false);
  });

  it("is marked the same with the same words pasted, and the same words left as words", () => {
    const marked: Sentence = { ...said, pasted: [{ from: 2, to: 6 }], plain: ["today"] };
    expect(sameMarks(said, { ...said, pasted: [], plain: [] })).toBe(true);
    expect(sameMarks(marked, { ...marked, pasted: [{ from: 2, to: 6 }] })).toBe(true);
    expect(sameMarks(marked, said)).toBe(false);
    expect(sameMarks(marked, { ...marked, plain: ["memo"] })).toBe(false);
    // The words are the same all the same: nothing is read again for it.
    expect(sameSentence(marked, said)).toBe(true);
  });

  it("places the chips in the text as it is sent, trimmed", () => {
    const text = flatText(said).trim();
    const placed = placedChips(said);
    expect(placed.map((c) => text.slice(c.at, c.at + c.label.length))).toEqual(["Priya Natarajan", "Research memo"]);
    expect(placed[0]).not.toHaveProperty("raw");
  });

  it("draws a sent message from its text and chips, and leaves a chip that doesn't fit as its words", () => {
    const text = flatText(said).trim();
    const placed = placedChips(said);
    expect(piecesOf(text, placed)).toEqual(["Send ", placed[0], " the ", placed[1], " today"]);
    expect(piecesOf(text, [{ ...placed[0]!, at: 3 }])).toEqual([text]);
    expect(piecesOf(text, [])).toEqual([text]);
  });
});

describe("plain words with names found in them", () => {
  const words = "Send priya the memo today";
  it("become a sentence with a chip for each, in their places", () => {
    const s = chipped(words, [{ from: 5, to: 10, chip: priya }, { from: 15, to: 19, chip: memo }]);
    expect(s).toEqual({ scan: `Send ${OBJ} the ${OBJ} today`, chips: [{ at: 5, chip: priya }, { at: 11, chip: memo }] });
    expect(writtenText(s)).toBe(words);
  });

  it("stay as they are with nothing found", () => {
    expect(chipped(words, [])).toEqual({ scan: words, chips: [] });
  });
});

describe("a stretch of it", () => {
  // "Is this right?", a paste of two lines, then "Tell ⟨Priya⟩".
  const scan = `Is this right?\n${OBJ} called.\nShe agreed.\nTell ${OBJ}`;
  const [from, to] = [15, 36];
  const all: Sentence = { scan, chips: [{ at: 15, chip: memo }, { at: 42, chip: priya }], pasted: [{ from, to }], plain: ["sam"] };

  it("is a sentence of its own, with its own chips in their places", () => {
    expect(scan.slice(from, to)).toBe(`${OBJ} called.\nShe agreed.`);
    expect(partOfSentence(all, 37, scan.length)).toEqual({ scan: `Tell ${OBJ}`, chips: [{ at: 5, chip: priya }], plain: ["sam"] });
    // Half in and half out of it: only what is in it is pasted.
    expect(partOfSentence(all, 8, 24)).toEqual({ scan: `right?\n${OBJ} called.`.slice(0, 16), chips: [{ at: 7, chip: memo }], pasted: [{ from: 7, to: 16 }], plain: ["sam"] });
  });

  it("can be left out: a line ends where it was, and the rest keep their places", () => {
    const rest = sentenceWithout(all, [{ from, to }]);
    expect(rest).toEqual({ scan: `Is this right?\n\n\nTell ${OBJ}`, chips: [{ at: 22, chip: priya }] });
    expect(flatText(rest)).toBe("Is this right?\n\n\nTell Priya Natarajan");
    // In any order, and over one another.
    expect(sentenceWithout(all, [{ from: 20, to }, { from: 0, to: 24 }]).scan).toBe(`\n\n\nTell ${OBJ}`);
    // Nothing is left to say but a line that ended.
    expect(sentenceWithout(all, [{ from: 0, to: scan.length }])).toEqual({ scan: "\n", chips: [] });
    expect(sentenceWithout(all, [])).toBe(all);
  });
});

describe("a record's page", () => {
  it("is its own, and a date, a case, an app and a chip with no record have none", () => {
    expect((["person", "client", "matter", "document", "chat"] as const).map((kind) => pageOf({ kind, id: "x1" }))).toEqual(["/clients/people/x1", "/clients/x1", "/matters/x1", "/docs/x1", "/chats/x1"]);
    expect((["date", "case", "app"] as const).map((kind) => pageOf({ kind, id: "x1" }))).toEqual([null, null, null]);
    expect(pageOf({ kind: "person", id: null })).toBeNull();
  });
});
