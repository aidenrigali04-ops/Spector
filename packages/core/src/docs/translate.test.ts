import { describe, expect, it } from "vitest";
import { bold, doc, footnote, heading, para, type DocJSON } from "./build";
import { DRAFT_ID, DRAFTED } from "./draft";
import {
  asksToTranslate,
  documentLanguage,
  figuresOff,
  LANGUAGES,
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
    // The same in every language, with no words to read.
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
    // The chip's line and the footer didn't come back either.
    expect(translateLeft(LEASE, left)).toEqual({ lines: 2, margins: 1 });
  });

  it("marks every line, and has one looked at that came back as it went, unless it's a name", () => {
    const lines = doc(para("Bellhaven Marine LLC"), para("410 Harbor Road, Portland, ME 04101"), para("No pets are allowed."), para("Nothing came back for this."));
    const same = translatePieces(lines).slice(0, 3).map(({ n, bits }) => ({ n, bits: bits as TranslatedPiece["bits"] }));
    expect(made(same, lines).content!.map((b) => b.attrs![DRAFTED])).toEqual([[], [], ["“No pets are allowed.”"], ["“Nothing came back for this.”"]]);
    expect(translateLeft(lines, same)).toEqual({ lines: 2, margins: 0 });
  });

  it("keeps a footer as it was when its figures are off, and counts it: it can't carry a mark", () => {
    const pieces = [...SPANISH.slice(0, 4), { ...SPANISH[4]!, unsure: ["9"] }];
    expect(made(pieces).attrs!.footer).toEqual(LEASE.attrs!.footer);
    expect(translateLeft(LEASE, pieces)).toEqual({ lines: 0, margins: 1 });
    expect(translateLeft(LEASE, SPANISH)).toEqual({ lines: 0, margins: 0 });
  });

  it("keeps the gaps on a line as they were, underlined ones too: they're where somebody signs", () => {
    const rule = { type: "text", text: "\t\t", marks: [{ type: "underline" }] };
    const signing = doc(para("By: ", rule, "\tDate:      "));
    const [piece] = translatePieces(signing);
    expect(piece!.bits).toEqual([{ text: "By: ", look: 0 }, { keep: 0, reads: "a gap" }, { keep: 1, reads: "a gap" }, { text: "Date:", look: 0 }, { keep: 2, reads: "a gap" }]);
    const { content } = made([es(0, { text: "Por: ", look: 0 }, { keep: 0 }, { keep: 1 }, { text: "Fecha:", look: 0 }, { keep: 2 })], signing);
    expect(content![0]!.content).toEqual([{ type: "text", text: "Por: " }, rule, { type: "text", text: "\t" }, { type: "text", text: "Fecha:" }, { type: "text", text: "      " }]);
  });

  it("uses no line that keeps what the original doesn't, or keeps it twice", () => {
    for (const bits of [[{ text: "Solo para ", look: 0 }, { keep: 0 }, { keep: 0 }], [{ text: "Solo para ", look: 0 }, { keep: 3 }], [{ text: "Solo.", look: 0 }]]) expect(made([es(4, ...bits)]).content![4]!.content).toEqual(LEASE.content![4]!.content);
  });

  it("knows English as the language it is, and ignores a look that isn't there", () => {
    const { attrs, content } = translatedDocument(doc(para("Renta")), [es(0, { text: "Rent", look: 7 })], { language: "en", id: "d2" });
    expect(attrs!.language).toBe("en");
    expect(documentLanguage({ attrs })).toBeNull();
    expect(content![0]!.content).toEqual([{ type: "text", text: "Rent" }]);
  });
});

describe("what doesn't match the original", () => {
  it.each([
    ["$1,500.00 by January 8, 2027", "1.500,00 $ antes del 8 de enero de 2027", "es", []],
    ["Due January 8, 2027.", "2027年1月8日到期。", "zh-Hans", []],
    ["2027年1月8日到期。", "Due January 8, 2027.", "en", []],
    ["Due January 8, 2027.", "Đến hạn ngày 8 tháng 1 năm 2027.", "vi", []],
    ["Due the 8th day of January, 2027.", "Срок: 8 января 2027 года.", "ru", []],
    ["Due January 8, 2027.", "Dwat peye 8 janvye 2027.", "ht", []],
    ["The tenant may 3 times ask.", "El arrendatario puede pedirlo 3 veces.", "es", []],
    ["thirty (30) days", "treinta (30) días", "es", []],
    ["at 05:00", "a las 5:00", "es", []],
    ["$14,200 a month", "$14,000 al mes", "es", ["14,000", "14,200"]],
    ["Sections 4 and 4", "Sección 4", "es", ["4"]],
    ["$14,200.00", "$1,420,000", "es", ["1,420,000", "14,200.00"]],
    ["$4.50 a page", "$450 por página", "es", ["450", "4.50"]],
    ["1.5% a month", "15% al mes", "es", ["15", "1.5"]],
    ["Section 4.2", "Sección 42", "es", ["42", "4.2"]],
    ["0% interest until May 1", "sin interés hasta el 1 de mayo", "es", ["0"]],
    ["5 installments from May 1", "plazos desde el 1 de mayo", "es", ["5"]],
    ["$5,000", "€5,000", "de", ["€5,000"]],
    ["Due January 8, 2027.", "Vence el 8 de febrero de 2027.", "es", ["January 8"]],
    ["Due January 8, 2027.", "2027年8月1日到期。", "zh-Hans", ["1", "8", "January 8"]],
    ["2027年1月8日到期。", "Due February 8, 2027.", "en", ["1月"]],
    ["By: ________ on [Date]", "Por: ________ el", "es", ["________"]],
  ] as const)("%s, %s", (before, after, language, off) => expect(figuresOff(before, after, language)).toEqual(off));

  it("knows the months of every language there is", () => {
    for (const { id } of LANGUAGES) {
      const named = new Intl.DateTimeFormat(id, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(2027, 2, 9));
      if (id !== "ht") expect(figuresOff("March 9, 2027", named, id), named).toEqual([]);
      expect(figuresOff("March 9, 2027", "9 / 2027", id), id).toContain("March 9");
    }
  });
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
    ["translate this letter from Spanish", null],
    ["translate this from Spanish to French", "fr"],
    ["I need a copy in Polish", "pl"],
  ])("%s", (request, language) => expect(asksToTranslate(request)).toEqual({ language }));

  it.each(["translate clause 4 into Spanish", "What does the lease say in Spanish?", "Make a copy", "Does it need a certified translation?", "translate this into Klingon", "Polish this draft copy", "polish this version"])("not: %s", (request) =>
    expect(asksToTranslate(request)).toBeNull(),
  );
});

it("names the new document after the old one, within what a title takes", () => {
  expect(translatedTitle("Lease", { name: "Spanish" }, 200)).toBe("Lease (Spanish)");
  expect(translatedTitle("x".repeat(300), { name: "Spanish" }, 200)).toHaveLength(200);
});
