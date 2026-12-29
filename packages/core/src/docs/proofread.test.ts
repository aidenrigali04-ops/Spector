import { describe, expect, it } from "vitest";
import type { DocJSON } from "./build";
import { asksToProofread, PROOF_MAX, proofPart } from "./proofread";

const t = (text: string, ...marks: string[]): DocJSON => ({ type: "text", text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const p = (...content: (string | DocJSON)[]): DocJSON => ({ type: "paragraph", content: content.map((c) => (typeof c === "string" ? t(c) : c)) });
const doc = (...content: DocJSON[]): DocJSON => ({ type: "doc", content });
const chip = (label: string): DocJSON => ({ type: "mention", attrs: { kind: "client", id: "c1", label } });
const note = (text: string): DocJSON => ({ type: "footnote", content: [t(text)] });

describe("the part of a document that's proofread", () => {
  it("is each paragraph with words, by its place among the text blocks", () => {
    const { pieces, next, skipped } = proofPart(doc(p("One."), p(), p("Two."), { type: "bulletList", content: [{ type: "listItem", content: [p("Three.")] }] }));
    expect(pieces.map((x) => [x.index, x.text])).toEqual([[0, "One."], [2, "Two."], [3, "Three."]]);
    expect({ next, skipped }).toEqual({ next: null, skipped: [] });
  });

  it("keeps what isn't plain text as one character, with where each character is in the line", () => {
    const [piece] = proofPart(doc(p("For ", chip("Orrin Vale"), " only", { type: "hardBreak" }, "now."))).pieces;
    expect(piece!.text).toBe("For \uE000 only\uE001now.");
    expect(piece!.kept.map((k) => k.reads)).toEqual(["Orrin Vale", "a line break"]);
    expect(piece!.at[piece!.text.indexOf("only")]).toBe(6);
    expect(piece!.at.at(-1)).toBe(15);
  });

  it("leaves out what's quoted or only suggested, and a footnote's own words, and says so", () => {
    const { pieces, skipped } = proofPart(doc({ type: "blockquote", content: [p("Dont.")] }, p("Kept ", t("new", "insertion"), t("old", "deletion"), " words", note("Se above."), ".")));
    expect(pieces).toHaveLength(1);
    expect(pieces[0]!.kept.map((k) => k.reads)).toEqual(["new", "", "a footnote"]);
    expect([...skipped].sort()).toEqual(["footnotes", "quoted", "suggested"]);
  });

  it("goes on from where the one before it stopped", () => {
    const long = "word ".repeat(PROOF_MAX / 10);
    const content = doc(p(long), p(long), p("Last."));
    const first = proofPart(content);
    expect(first.pieces.map((x) => x.index)).toEqual([0, 1]);
    expect(first.next).toBe(2);
    expect(proofPart(content, 2)).toMatchObject({ pieces: [{ index: 2, text: "Last." }], next: null });
    // One paragraph too long for a part is still a part.
    expect(proofPart(doc(p(long.repeat(3)), p("Next.")))).toMatchObject({ pieces: [{ index: 0 }], next: 1 });
  });
});

describe("a request to proofread", () => {
  it("is one for the whole document, in any words", () => {
    for (const s of ["Proofread this", "can you proof-read the document please?", "Fix the typos.", "Check spelling and grammar", "Are there any typos in this letter?", "Please fix all of the spelling mistakes for me"]) expect(asksToProofread(s), s).toBe(true);
  });
  it("isn't one about some of it, or for anything besides", () => {
    for (const s of ["Fix the spelling of Okonkwo", "Fix the typo in section 4", "Fix the typos in this paragraph", "Check the spelling on this page", "Proofread this and make it shorter", "Fix the errors", "Who checks the invoices?", ""]) expect(asksToProofread(s), s).toBe(false);
  });
});
