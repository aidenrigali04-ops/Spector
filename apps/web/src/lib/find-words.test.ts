import { describe, expect, it } from "vitest";
import { cutAtFinds, findHash, pagesAround, wordsIn } from "./find-words";

describe("the words at the end of an address", () => {
  it.each(["lumbar strain", '"lumbar strain" -knee', "50% & more #2", "peña + ñu", "a=b&c"])("%s comes back as it was", (words) => {
    const hash = findHash(words);
    expect(hash).toMatch(/^#find=[^\s#&]+$/);
    expect(wordsIn(hash)).toBe(words);
    // As the browser gives it, from a whole address.
    expect(wordsIn(new URL(`https://spector.test/matters/m1${hash}`).hash)).toBe(words);
  });

  it("is nothing for no words, and none are read from anything else", () => {
    expect(findHash("   ")).toBe("");
    for (const hash of ["", "#", "#passage", "#find=", "#find=%E0%A4%A", "#q=lumbar"]) expect(wordsIn(hash)).toBe("");
  });

  it("holds as much as a search reads, and never half a character", () => {
    expect(wordsIn(findHash(` ${"x".repeat(300)} `))).toHaveLength(200);
    // An emoji cut in two at the 200th character, and one pasted in half, can't be put in an address.
    expect(wordsIn(findHash(`${"x".repeat(199)}🙂`))).toBe("x".repeat(199));
    expect(wordsIn(findHash("lumbar \ud83d"))).toBe("lumbar");
  });

  it("ends a longer passage after a whole word: no page says half of one", () => {
    const passage = `${"struck ".repeat(28)}then the plaintiff fell`; // its 200th character is in "then"
    expect(passage.slice(0, 200)).toMatch(/ then$/);
    expect(wordsIn(findHash(passage))).toBe(`${"struck ".repeat(28)}then`);
    expect(wordsIn(findHash(`x${passage}`))).toBe(`x${"struck ".repeat(28)}`.trim());
  });
});

describe("a page's text cut at the words found", () => {
  const text = "Lumbar strain, left lumbar.";
  const spans = [
    { start: 0, end: 6 },
    { start: 20, end: 26 },
  ];
  const said = (parts: { text: string; found: boolean }[]) => parts.map((p) => (p.found ? `[${p.text}]` : p.text)).join("");

  it("keeps every letter", () => {
    expect(said(cutAtFinds(text, spans))).toBe("[Lumbar] strain, left [lumbar].");
    expect(cutAtFinds(text, []).map((p) => p.text)).toEqual([text]);
    expect(cutAtFinds("", [])).toEqual([]);
  });

  it("cuts a stretch of it, and a word that runs over its edge", () => {
    expect(said(cutAtFinds(text, spans, 3, 23))).toBe("[bar] strain, left [lum]");
    expect(said(cutAtFinds(text, spans, 7, 14))).toBe("strain,");
  });
});

describe("the pages before and after", () => {
  it("goes round at the ends, and from a page that hasn't the words", () => {
    expect(pagesAround([2, 5, 9], 5)).toEqual({ previous: 2, next: 9 });
    expect(pagesAround([2, 5, 9], 9)).toEqual({ previous: 5, next: 2 });
    expect(pagesAround([2, 5, 9], 1)).toEqual({ previous: 9, next: 2 });
    expect(pagesAround([2, 5, 9], 7)).toEqual({ previous: 5, next: 9 });
  });
  it("is nothing when there's no other", () => {
    expect(pagesAround([], 1)).toBeNull();
    expect(pagesAround([4], 4)).toBeNull();
    expect(pagesAround([4], 1)).toEqual({ previous: 4, next: 4 });
  });
});
