import { describe, expect, it } from "vitest";
import { bold, doc, footnote, heading, para, type DocJSON } from "./build";
import { DRAFT_ID, DRAFTED } from "./draft";
import {
  asksToTranslate,
  documentLanguage,
  figuresOff,
  pieceText,
  TRANSLATE_PART,
  TRANSLATE_PART_PIECES,
  translatedDocument,
  translatedTitle,
  translateLeft,
  translateParts,
  translatePieces,
  type TranslatedPiece,
} from "./translate";

const LEASE: DocJSON = {
  type: "doc",
  attrs: { styles: { body: "kept" }, footer: { type: "doc", content: [para("Page ", { type: "pageNumber" }, " of the lease")] } },
  content: [
    heading(1, "Rent"),
    para(bold("Tenant"), " shall pay ", bold("Landlord"), " $14,200 a month.", footnote("Due on the 1st day.")),
    { type: "codeBlock", content: [{ type: "text", text: "do not touch" }] },
    para("$14,200"),
    para("For ", { type: "mention", attrs: { kind: "client", id: "c1", label: "Bellhaven Marine" } }, " only."),
  ],
};
const es = (n: number, ...bits: TranslatedPiece["bits"]): TranslatedPiece => ({ n, bits });
const SPANISH = [
  es(0, { text: "Renta", look: 0 }),
  es(1, { text: "El ", look: 0 }, { text: "Arrendatario", look: 1 }, { text: " pagará al ", look: 0 }, { text: "Arrendador", look: 1 }, { text: " $14,200 al mes.", look: 0 }, { keep: 0 }),
  es(2, { text: "Vence el día 1.", look: 0 }),
  es(4, { text: "Solo para ", look: 0 }, { keep: 0 }, { text: ".", look: 0 }),
  es(5, { text: "Página ", look: 0 }, { keep: 0 }, { text: " del arrendamiento", look: 0 }),
];
const made = (pieces: readonly TranslatedPiece[] = SPANISH, content = LEASE) => translatedDocument(content, pieces, { language: "es", id: "d1" });

describe("reading a document as pieces", () => {
  it("takes headings, paragraphs, footnotes and footers, each with its looks and what it keeps", () => {
    expect(translatePieces(LEASE)).toEqual([
      { n: 0, where: "heading", bits: [{ text: "Rent", look: 0 }] },
      { n: 1, where: "text", bits: [{ text: "Tenant", look: 1 }, { text: " shall pay ", look: 0 }, { text: "Landlord", look: 1 }, { text: " $14,200 a month.", look: 0 }, { keep: 0, reads: "a footnote" }] },
      { n: 2, where: "footnote", bits: [{ text: "Due on the 1st day.", look: 0 }] },
      { n: 4, where: "text", bits: [{ text: "For ", look: 0 }, { keep: 0, reads: "Bellhaven Marine" }, { text: " only.", look: 0 }] },
      { n: 5, where: "footer", bits: [{ text: "Page ", look: 0 }, { keep: 0, reads: expect.any(String) }, { text: " of the lease", look: 0 }] },
    ]);
  });

  it("reads the document as it stands: what's only suggested in is left out", () => {
    const suggested = doc(para("Rent is due.", { type: "text", text: " Interest runs.", marks: [{ type: "insertion", attrs: { id: 1 } }] }), para({ type: "text", text: "Kept.", marks: [{ type: "deletion", attrs: { id: 2 } }] }));
    expect(translatePieces(suggested).map((p) => pieceText(p.bits))).toEqual(["Rent is due.", "Kept."]);
  });

  it("asks for a long document in parts", () => {
    const long = doc(...Array.from({ length: 10 }, (_, i) => para(`${i} ${"word ".repeat(400)}`)));
    const parts = translateParts(translatePieces(long));
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(part.reduce((n, p) => n + pieceText(p.bits).length, 0)).toBeLessThanOrEqual(TRANSLATE_PART);
    expect(parts.flat().map((p) => p.n)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const short = translateParts(translatePieces(doc(...Array.from({ length: TRANSLATE_PART_PIECES + 1 }, () => para("Yes.")))));
    expect(short.map((p) => p.length)).toEqual([TRANSLATE_PART_PIECES, 1]);
  });
});

describe("the translated document", () => {
  it("has the new words with the old looks, and everything else as it was", () => {
    const { content = [], attrs } = made();
    expect(content.map((b) => b.type)).toEqual(LEASE.content!.map((b) => b.type));
    const [head, rent, code, amount, chip] = content;
    expect(head).toMatchObject({ type: "heading", attrs: { level: 1, [DRAFTED]: [], [DRAFT_ID]: "d1" }, content: [{ text: "Renta" }] });
    expect(rent!.content!.map((c) => [c.text ?? c.type, c.marks?.map((m) => m.type)])).toEqual([
      ["El ", undefined],
      ["Arrendatario", ["bold"]],
      [" pagará al ", undefined],
      ["Arrendador", ["bold"]],
      [" $14,200 al mes.", undefined],
      ["footnote", undefined],
    ]);
    expect(rent!.content!.at(-1)!.content).toEqual([{ type: "text", text: "Vence el día 1." }]);
    expect(code).toEqual(LEASE.content![2]);
    // The same in every language, and nothing to read.
    expect(amount).toEqual(LEASE.content![3]);
    expect(chip!.content![1]).toEqual(LEASE.content![4]!.content![1]);
    expect(attrs).toMatchObject({ language: "es", styles: { body: "kept" } });
    expect((attrs!.footer as DocJSON).content![0]!.content!.map((c) => c.text ?? c.type)).toEqual(["Página ", "pageNumber", " del arrendamiento"]);
    expect(documentLanguage({ attrs })).toMatchObject({ name: "Spanish" });
  });

  it("puts the figures to check on the paragraph, a footnote's with the paragraph it's in", () => {
    const { content } = made([SPANISH[0]!, { ...SPANISH[1]!, unsure: ["$14,000"] }, { ...SPANISH[2]!, unsure: ["15"] }]);
    expect(content![1]!.attrs![DRAFTED]).toEqual(["$14,000", "15"]);
  });

  it("leaves what couldn't be translated as it was, to check by how it begins", () => {
    const left: TranslatedPiece[] = [SPANISH[0]!, { n: 1, bits: [], left: true }, SPANISH[2]!];
    const { content } = made(left);
    expect(content![1]!.content![0]).toEqual(LEASE.content![1]!.content![0]);
    expect(content![1]!.attrs![DRAFTED]).toEqual(["“Tenant shall pay Landlord $14,200 a…”"]);
    expect(translateLeft(left)).toBe(1);
  });

  it("marks nothing on a name that reads the same, and a long line that came back the same", () => {
    const names = doc(para("Bellhaven Marine LLC"), para("The parties agree that the rent for each month is due on its first day."));
    const same = translatePieces(names).map(({ n, bits }) => ({ n, bits: bits as TranslatedPiece["bits"] }));
    const { content } = made(same, names);
    expect(content![0]!.attrs?.[DRAFTED]).toBeUndefined();
    expect(content![1]!.attrs![DRAFTED]).toHaveLength(1);
  });

  it("keeps a footer as it was when its figures are off: it can't carry a mark", () => {
    const { attrs } = made([{ ...SPANISH[4]!, unsure: ["9"] }]);
    expect(attrs!.footer).toEqual(LEASE.attrs!.footer);
  });

  it("knows English as the language it is, and ignores a look or a kept thing that isn't there", () => {
    const { attrs, content } = translatedDocument(doc(para("Renta")), [es(0, { text: "Rent", look: 7 }, { keep: 3 })], { language: "en", id: "d2" });
    expect(attrs!.language).toBe("en");
    expect(documentLanguage({ attrs })).toBeNull();
    expect(content![0]!.content).toEqual([{ type: "text", text: "Rent" }]);
  });
});

describe("figures", () => {
  it.each([
    ["$1,500.00 by January 8, 2027", "1.500,00 $ antes del 8 de enero de 2027", []],
    ["Due January 8, 2027.", "2027年1月8日到期。", []],
    ["2027年1月8日到期。", "Due January 8, 2027.", []],
    ["thirty (30) days", "treinta (30) días", []],
    ["$14,200 a month", "$14,000 al mes", ["14,000", "14,200"]],
    ["Sections 4 and 4", "Sección 4", ["4"]],
    ["at 05:00", "a las 5:00", []],
  ])("%s, %s", (before, after, off) => expect(figuresOff(before, after)).toEqual(off));
});

describe("asking for a translation", () => {
  it.each([
    ["Translate this into Spanish", "es"],
    ["can you translate the whole lease to Vietnamese for my client?", "vi"],
    ["Make a Spanish version", "es"],
    ["translate this document from Spanish into English", "en"],
    ["translate into simplified Chinese", "zh-Hans"],
    ["Translate this document from English to Haitian Creole.", "ht"],
    ["Translate this", null],
  ])("%s", (request, language) => expect(asksToTranslate(request)).toEqual({ language }));

  it.each(["translate clause 4 into Spanish", "What does the lease say in Spanish?", "Make a copy", "Does it need a certified translation?", "translate this into Klingon"])("not: %s", (request) =>
    expect(asksToTranslate(request)).toBeNull(),
  );
});

it("names the new document after the old one, within what a title takes", () => {
  expect(translatedTitle("Lease", { name: "Spanish" }, 200)).toBe("Lease (Spanish)");
  expect(translatedTitle("x".repeat(300), { name: "Spanish" }, 200)).toHaveLength(200);
});
