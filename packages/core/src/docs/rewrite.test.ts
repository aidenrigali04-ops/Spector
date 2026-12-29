import { describe, expect, it } from "vitest";
import type { DocJSON } from "./build";
import { STAND_IN } from "./find";
import { firstPart, keepsAll, keptMark, rewriteParts, rewritePieces, REWRITE_MAX, selectedRuns, withSpacesOf, type RewriteTarget } from "./rewrite";

const t = (text: string, ...marks: string[]): DocJSON => ({ type: "text", text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const p = (...content: DocJSON[]): DocJSON => ({ type: "paragraph", content });
const doc = (...content: DocJSON[]): DocJSON => ({ type: "doc", content });
const field: DocJSON = { type: "mergeField", attrs: { key: "Client.Name" } };
const note: DocJSON = { type: "footnote", content: [t("See 4.2.")] };
const at = (index: number, start: number, end: number, text: string): RewriteTarget => ({ index, start, end, text });

describe("reading a selection from the document", () => {
  const DOC = doc(p(t("The "), t("tenant", "bold"), t(" shall pay "), field, t(" rent"), note, t(".")), { type: "bulletList", content: [{ type: "listItem", content: [p(t("On the first."))] }] });

  it("takes each stretch as the document has it, what isn't text one kept character", () => {
    const line = `The tenant shall pay ${STAND_IN} rent${STAND_IN.repeat(10)}.`;
    const got = rewritePieces(DOC, [at(0, 0, line.length, line), at(1, 0, 6, "On the")]);
    expect(got).toMatchObject({
      pieces: [
        { index: 0, text: `The tenant shall pay ${keptMark(0)} rent${keptMark(1)}.`, kept: [{ mark: keptMark(0) }, { mark: keptMark(1), reads: "a footnote" }] },
        { index: 1, start: 0, end: 6, text: "On the", kept: [] },
      ],
    });
    expect(rewritePieces(DOC, [at(0, 4, 10, "tenant")])).toMatchObject({ pieces: [{ text: "tenant" }] });
  });

  it("says when the words aren't there any more, out of order or not words at all", () => {
    for (const targets of [[at(0, 4, 10, "Tenant")], [at(7, 0, 3, "The")], [at(1, 0, 2, "On"), at(0, 0, 3, "The")], [at(0, 21, 22, STAND_IN)], []]) expect(rewritePieces(DOC, targets)).toEqual({ bar: "changed" });
  });

  it("leaves what's only suggested, and too much at once", () => {
    const pending = doc(p(t("Pay "), { ...t("now"), marks: [{ type: "insertion", attrs: { id: 1 } }] }, t(" please")));
    expect(rewritePieces(pending, [at(0, 0, 7, "Pay now")])).toEqual({ bar: "suggested" });
    expect(rewritePieces(pending, [at(0, 8, 14, "please")])).toMatchObject({ pieces: [{ text: "please" }] });
    // A new format somebody suggested: a suggestion on the same words would drop it.
    expect(rewritePieces(doc(p(t("Pay "), t("now", "modification"))), [at(0, 0, 7, "Pay now")])).toEqual({ bar: "suggested" });
    const long = "word ".repeat(REWRITE_MAX / 4);
    expect(rewritePieces(doc(p(t(long))), [at(0, 0, long.length, long)])).toEqual({ bar: "too_long" });
  });

  it("leaves code, which can't take a suggestion", () => {
    const code = doc(p(t("Run "), t("npm start", "code"), t(" first")), { type: "codeBlock", content: [t("npm start")] });
    expect(rewritePieces(code, [at(0, 0, 13, "Run npm start")])).toEqual({ bar: "code" });
    expect(rewritePieces(code, [at(1, 0, 9, "npm start")])).toEqual({ bar: "code" });
    expect(rewritePieces(code, [at(0, 14, 19, "first")])).toMatchObject({ pieces: [{ text: "first" }] });
  });
});

describe("what a question about a selection is about", () => {
  const change = (type: string, text: string) => ({ ...t(text), marks: [{ type, attrs: { id: 1 } }] });
  const DOC = doc(p(t("Fees are due.")), p(t("Within "), change("deletion", "thirty"), change("insertion", "sixty"), t(" days"), note, t(" of "), field, t("."))) as DocJSON;
  const line = `Within thirtysixty days${STAND_IN.repeat(10)} of ${STAND_IN}.`;

  it("is read from the document, with what's only suggested told apart", () => {
    const [runs] = selectedRuns(DOC, [at(1, 7, line.length, line.slice(7))])!;
    expect(runs!.slice(0, 2)).toEqual([{ text: "thirty", change: "removed" }, { text: "sixty", change: "added" }]);
    expect(runs!.slice(2).map((r) => r.text).join("")).toMatch(/^ days of .+\.$/);
    // A paragraph suggested out whole takes its words with it.
    expect(selectedRuns(doc({ ...p(t("Fees are due.")), marks: [{ type: "deletion" }] } as DocJSON), [at(0, 0, 4, "Fees")])).toEqual([[{ text: "Fees", change: "removed" }]]);
  });

  it("is found where it moved to, and is nothing once its words are gone", () => {
    const moved = doc(p(t("New.")), ...DOC.content!, p(t("Fees are due.")));
    expect(selectedRuns(moved, [at(0, 0, 4, "Fees")])).toEqual([[{ text: "Fees" }]]);
    expect(selectedRuns(moved, [at(0, 0, 4, "Rent")])).toBeNull();
    expect(selectedRuns(moved, [at(0, 0, 4, "Fees"), at(1, 0, 4, "Rent")])).toBeNull();
  });

  it("is the first part of one that's too long", () => {
    expect(firstPart([at(0, 2, 6, "Fees"), at(1, 0, 6, "Within"), at(2, 0, 1, "x")], 6)).toEqual([at(0, 2, 6, "Fees"), at(1, 0, 2, "Wi")]);
  });
});

describe("what a rewrite changes", () => {
  const read = (before: string, after: string) => rewriteParts(before, after).map((x) => `${{ same: "=", added: "+", removed: "-" }[x.kind]}${x.text}`);

  it("is the words that change, and nothing else", () => {
    expect(read("The tenant shall pay rent prior to the first.", "The tenant must pay rent before the first.")).toEqual(["=The tenant ", "-shall", "+must", "= pay rent ", "-prior to", "+before", "= the first."]);
  });

  it("is the whole stretch when little is shared", () => {
    expect(read("In the event that the same shall occur, notice is to be given.", "Tell us if it happens.")).toEqual(["-In the event that the same shall occur, notice is to be given.", "+Tell us if it happens."]);
  });

  it("never takes in what's kept, whatever goes around it", () => {
    const [a, b] = [keptMark(0), keptMark(1)];
    const parts = rewriteParts(`Payment by ${a} is hereby required${b}.`, `${a} must pay${b}.`);
    expect(parts.filter((x) => x.kind !== "same").map((x) => x.text).join("")).not.toMatch(/[\uE000-\uE3FF]/);
    expect(parts.filter((x) => x.kind !== "removed").map((x) => x.text).join("")).toBe(`${a} must pay${b}.`);
    expect(parts.filter((x) => x.kind !== "added").map((x) => x.text).join("")).toBe(`Payment by ${a} is hereby required${b}.`);
  });

  it("is only used when it has everything that's kept, once and in order", () => {
    const [a, b] = [keptMark(0), keptMark(1)];
    expect(keepsAll(`${a} pays ${b}`, `So ${a} must pay ${b}.`)).toBe(true);
    for (const after of [`${a} pays`, `${b} is paid by ${a}`, `${a} ${a} pays ${b}`]) expect(keepsAll(`${a} pays ${b}`, after)).toBe(false);
  });

  it("leaves the spaces of the words that stay as they were", () => {
    const before = "1.\tProvider  shall pay under § 4.  Notice is due.";
    expect(withSpacesOf(before, "1. Provider shall pay under § 4. Notice is due.")).toBe(before);
    expect(withSpacesOf(before, "1. Provider must pay under § 4. Notice is due.")).toBe(before.replace("shall", "must"));
    const a = keptMark(0);
    expect(withSpacesOf(`To ${a}\tnow.`, `To ${a} today.`)).toMatch(new RegExp(`^To ${a}\\stoday\\.$`));
  });
});
