import { describe, expect, it } from "vitest";
import {
  ANCHOR_CONTEXT,
  anchorAt,
  COMMENT_REACTIONS,
  findAnchor,
  isCommentReaction,
  MAX_COMMENT_QUOTE,
  sameAnchor,
  stackCards,
} from "./comments";

const TEXT =
  "The Tenant shall pay rent.\nThe Tenant shall keep the premises clean.\nThe Landlord shall repair.";

describe("comment anchors", () => {
  it("quotes the text with what's either side of it, and where it was", () => {
    const from = TEXT.indexOf("keep");
    const anchor = anchorAt(TEXT, from, from + 4)!;
    expect(anchor.quote).toBe("keep");
    expect(anchor.prefix).toBe(TEXT.slice(from - ANCHOR_CONTEXT, from));
    expect(anchor.suffix).toBe(TEXT.slice(from + 4, from + 4 + ANCHOR_CONTEXT));
    expect([anchor.from, anchor.to]).toEqual([from, from + 4]);
  });

  it("refuses nothing, a range outside the text, and more than a thread may quote", () => {
    expect(anchorAt(TEXT, 3, 3)).toBeNull();
    expect(anchorAt(TEXT, 5, 2)).toBeNull();
    expect(anchorAt(TEXT, 0, TEXT.length + 1)).toBeNull();
    const long = "a".repeat(MAX_COMMENT_QUOTE + 1);
    expect(anchorAt(long, 0, long.length)).toBeNull();
    expect(anchorAt(long, 0, MAX_COMMENT_QUOTE)).not.toBeNull();
  });

  it("cuts its context at whole characters, never through an emoji", () => {
    const quote = "pay rent";
    // 31 letters then an emoji: 32 units back from the quote ends inside the emoji's two halves.
    const text = `😀${"a".repeat(31)}${quote}${"b".repeat(31)}😀😀`;
    const from = text.indexOf(quote);
    const anchor = anchorAt(text, from, from + quote.length)!;
    expect(anchor.prefix).toBe("a".repeat(31));
    expect(anchor.suffix).toBe("b".repeat(31));
    expect(() => JSON.parse(JSON.stringify(anchor))).not.toThrow();
    expect(JSON.stringify(anchor)).not.toMatch(/\\ud[89a-f]/i);
    // Whole emojis inside the context stay.
    const near = `x😀${quote}😀y`;
    expect(anchorAt(near, 3, 3 + quote.length)).toMatchObject({ prefix: "x😀", suffix: "😀y" });
  });

  it("finds its quote where it was", () => {
    const from = TEXT.indexOf("premises");
    const anchor = anchorAt(TEXT, from, from + 8)!;
    expect(findAnchor(TEXT, anchor)).toEqual({ from, to: from + 8 });
  });

  it("follows its quote when text before it changes", () => {
    const from = TEXT.indexOf("premises");
    const anchor = anchorAt(TEXT, from, from + 8)!;
    const changed = "NEW PARAGRAPH\n" + TEXT;
    expect(findAnchor(changed, anchor)).toEqual({ from: from + 14, to: from + 22 });
  });

  it("picks the quote whose surroundings match, of several", () => {
    // "The Tenant shall" twice: the second one, by what follows it.
    const second = TEXT.indexOf("The Tenant shall", 5);
    const anchor = anchorAt(TEXT, second, second + 16)!;
    const moved = "Preamble.\n" + TEXT;
    expect(findAnchor(moved, anchor)).toEqual({ from: second + 10, to: second + 26 });
  });

  it("takes the nearest of equally good matches", () => {
    const text = "x x x x x";
    const anchor = { quote: "x", prefix: "", suffix: "", from: 5, to: 6 };
    expect(findAnchor(text, anchor)).toEqual({ from: 4, to: 5 });
  });

  it("is null when its quote is gone", () => {
    const from = TEXT.indexOf("repair");
    const anchor = anchorAt(TEXT, from, from + 6)!;
    expect(findAnchor(TEXT.replace("repair", "fix"), anchor)).toBeNull();
    expect(findAnchor(TEXT, { ...anchor, quote: "" })).toBeNull();
  });

  it("says whether two anchors are the same", () => {
    const a = anchorAt(TEXT, 4, 10)!;
    expect(sameAnchor(a, { ...a })).toBe(true);
    expect(sameAnchor(a, { ...a, from: 5 })).toBe(false);
    expect(sameAnchor(a, { ...a, suffix: "" })).toBe(false);
  });
});

describe("reactions", () => {
  it("takes only the picker's", () => {
    expect(COMMENT_REACTIONS.every(isCommentReaction)).toBe(true);
    expect(isCommentReaction("🤡")).toBe(false);
    expect(isCommentReaction("")).toBe(false);
  });
});

describe("cards in the margin", () => {
  it("sit beside their text when there's room", () => {
    expect(
      stackCards(
        [
          { top: 10, height: 50 },
          { top: 200, height: 50 },
        ],
        null,
      ),
    ).toEqual([10, 200]);
  });

  it("push down so none overlaps the one before", () => {
    expect(
      stackCards(
        [
          { top: 10, height: 50 },
          { top: 20, height: 40 },
          { top: 30, height: 10 },
        ],
        null,
      ),
    ).toEqual([10, 68, 116]);
  });

  it("put the active card beside its text, the ones above pushed up", () => {
    const cards = [
      { top: 100, height: 50 },
      { top: 110, height: 50 },
      { top: 120, height: 50 },
    ];
    expect(stackCards(cards, 1)).toEqual([52, 110, 168]);
  });

  it("never go above the top", () => {
    const cards = [
      { top: 0, height: 50 },
      { top: 10, height: 50 },
    ];
    expect(stackCards(cards, 1)).toEqual([0, 58]);
    expect(stackCards([{ top: -20, height: 10 }], null)).toEqual([0]);
    expect(stackCards([], null)).toEqual([]);
  });
});
