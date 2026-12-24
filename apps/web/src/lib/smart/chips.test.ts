import { describe, expect, it } from "vitest";
import { chipOf, flatText, OBJ, pageOf, piecesOf, placedChips, sameSentence, writtenText, type Sentence } from "./chips";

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

describe("a record's page", () => {
  it("is its own, and a date, a case, an app and a chip with no record have none", () => {
    expect((["person", "client", "matter", "document", "chat"] as const).map((kind) => pageOf({ kind, id: "x1" }))).toEqual(["/clients/people/x1", "/clients/x1", "/matters/x1", "/docs/x1", "/chats/x1"]);
    expect((["date", "case", "app"] as const).map((kind) => pageOf({ kind, id: "x1" }))).toEqual([null, null, null]);
    expect(pageOf({ kind: "person", id: null })).toBeNull();
  });
});
