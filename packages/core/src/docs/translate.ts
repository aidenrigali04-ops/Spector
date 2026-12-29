import type { DocJSON } from "./build";
import { DRAFT_ID, DRAFTED } from "./draft";
import { asRejected } from "./export";
import { FOOTNOTE } from "./footnotes";
import { HEADER_FOOTER_ATTRS } from "./header-footer";
import { readsAs } from "./lines";
import { TEXT_BLOCK_TYPES } from "./text";

/*
 * Translating a document into a new one (Slice 8, Task 41). It's read as pieces: each paragraph and heading, each
 * footnote, each line of a header or footer. A piece is its words by how they look, and what in it isn't words (a chip,
 * a merge field, a footnote's number, a line break), which is kept as it is. The words are asked for a part at a time,
 * and code puts them back in the document they came from, so its styles, numbering, tables and pictures are the
 * original's. Every paragraph is marked as unread, with the figures that don't match the original's to check.
 */

export interface Language {
  /** Its BCP 47 tag: what the document says of itself, and the page's `lang`. */
  id: string;
  name: string;
  /** Other names a person asks for it by. */
  also?: readonly string[];
  /** Docs' PDFs have the letters for it (docs/OPEN-ITEMS.md). */
  pdf: boolean;
}

/** What a document can be translated into: languages read from left to right, which is what the editor lays out. */
export const LANGUAGES = [
  { id: "hy", name: "Armenian", pdf: false },
  { id: "zh-Hans", name: "Chinese (Simplified)", also: ["chinese", "simplified chinese", "mandarin"], pdf: false },
  { id: "zh-Hant", name: "Chinese (Traditional)", also: ["traditional chinese", "cantonese"], pdf: false },
  { id: "en", name: "English", pdf: true },
  { id: "fr", name: "French", pdf: true },
  { id: "de", name: "German", pdf: true },
  { id: "ht", name: "Haitian Creole", also: ["creole"], pdf: true },
  { id: "hi", name: "Hindi", pdf: false },
  { id: "it", name: "Italian", pdf: true },
  { id: "ja", name: "Japanese", pdf: false },
  { id: "ko", name: "Korean", pdf: false },
  { id: "pl", name: "Polish", pdf: false },
  { id: "pt-BR", name: "Portuguese (Brazil)", also: ["portuguese", "brazilian portuguese"], pdf: true },
  { id: "ru", name: "Russian", pdf: false },
  { id: "es", name: "Spanish", pdf: true },
  { id: "tl", name: "Tagalog", also: ["filipino"], pdf: true },
  { id: "uk", name: "Ukrainian", pdf: false },
  { id: "vi", name: "Vietnamese", pdf: false },
] as const satisfies readonly Language[];
export type LanguageId = (typeof LANGUAGES)[number]["id"];
export const LANGUAGE_IDS = LANGUAGES.map((l) => l.id) as [LanguageId, ...LanguageId[]];

/** The document setting that says what language it was translated into, English too; null for one nobody translated. */
export const LANGUAGE = "language";
export const languageOf = (id: unknown): Language | null => LANGUAGES.find((l) => l.id === id) ?? null;
/** The language a document says it's in, when that isn't English. */
export const documentLanguage = (content: Pick<DocJSON, "attrs">): Language | null => {
  const language = languageOf(content.attrs?.[LANGUAGE]);
  return language?.id === "en" ? null : language;
};

/** The most characters and pieces asked for at once, and the most characters in all. */
export const TRANSLATE_PART = 8_000;
export const TRANSLATE_PART_PIECES = 60;
export const TRANSLATE_MAX = 120_000;
export const TRANSLATE_TERMS_MAX = 80;
export const TRANSLATE_TERM_CHARS = 120;

/** Words that look the same: `look` 0 is how most of the piece looks, and each other look has a number. */
export interface TranslateText {
  text: string;
  look: number;
}
export type TranslateBit = TranslateText | { keep: number; reads: string };
export interface TranslatePiece {
  /** Its place among the document's pieces, from 0. */
  n: number;
  where: "text" | "heading" | "footnote" | "header" | "footer";
  bits: TranslateBit[];
}

export type TranslatedBit = TranslateText | { keep: number };
export interface TranslatedPiece {
  n: number;
  bits: TranslatedBit[];
  /** What doesn't match the original: figures, a month, a citation, words that lost their link or their bold. */
  unsure?: string[];
  /** It couldn't be translated: it stays as it was, and says so. */
  left?: true;
}
/** How a defined term, a party or a court was put, so that the next part puts it the same. */
export interface TranslatedTerm {
  term: string;
  as: string;
}

export type DocTranslating =
  | { status: "translated"; pieces: TranslatedPiece[]; terms: TranslatedTerm[] }
  /** It reads in that language already. */
  | { status: "same" }
  | { status: "unusable" }
  | { status: "refused" };

type Marks = NonNullable<DocJSON["marks"]>;
const isText = (node: DocJSON): node is DocJSON & { text: string } => typeof node.text === "string";
const sameMarks = (a: Marks, b: Marks) => JSON.stringify(a) === JSON.stringify(b);

/** A gap on the line: a tab, or spaces typed for one. It's layout, and underlined it's a line to write or sign on. */
const GAP = /([ \u00a0]*\t[ \u00a0\t]*|[ \u00a0]{3,})/;
type Unit = { text: string; marks: Marks } | { kept: DocJSON; reads: string };

/** What a line holds, in order: its words, and what goes into the new line as it is. */
const unitsIn = (node: DocJSON): Unit[] =>
  (node.content ?? []).flatMap((child): Unit[] => {
    if (!isText(child)) return [{ kept: child, reads: readsAs(child) }];
    return child.text.split(GAP).flatMap((text, i): Unit[] => (!text ? [] : i % 2 ? [{ kept: { ...child, text }, reads: "a gap" }] : [{ text, marks: child.marks ?? [] }]));
  });

/** The ways the words of a line look, the commonest first and then in order; a space's look is nobody's. */
function looksIn(units: readonly Unit[]): Marks[] {
  const looks: { marks: Marks; size: number }[] = [];
  for (const unit of units) {
    if (!("text" in unit)) continue;
    const size = unit.text.replace(/\s/g, "").length;
    const had = looks.find((l) => sameMarks(l.marks, unit.marks));
    if (had) had.size += size;
    else looks.push({ marks: unit.marks, size });
  }
  const main = looks.reduce<(typeof looks)[number] | null>((m, l) => (!m || l.size > m.size ? l : m), null);
  return main ? [main, ...looks.filter((l) => l !== main && l.size > 0)].map((l) => l.marks) : [[]];
}

/** Everything in the document that holds a line of words, in the order they're read: headers and footers last. */
function linesIn(content: DocJSON): { node: DocJSON; where: TranslatePiece["where"] }[] {
  const out: { node: DocJSON; where: TranslatePiece["where"] }[] = [];
  const walk = (node: DocJSON, where: "header" | "footer" | null) => {
    if (!TEXT_BLOCK_TYPES.has(node.type ?? "")) return node.content?.forEach((child) => walk(child, where));
    // Code is written in no language.
    if (node.type === "codeBlock") return;
    out.push({ node, where: where ?? (node.type === "heading" ? "heading" : "text") });
    for (const child of node.content ?? []) if (child.type === FOOTNOTE) out.push({ node: child, where: "footnote" });
  };
  walk(content, null);
  for (const attr of HEADER_FOOTER_ATTRS) {
    const own = content.attrs?.[attr] as DocJSON | null | undefined;
    if (own) walk(own, attr === "header" || attr === "firstHeader" ? "header" : "footer");
  }
  return out;
}

function pieceOf(node: DocJSON, n: number, where: TranslatePiece["where"]): TranslatePiece | null {
  const units = unitsIn(node);
  const looks = looksIn(units);
  const bits: TranslateBit[] = [];
  let keep = 0;
  for (const unit of units) {
    if ("kept" in unit) {
      bits.push({ keep: keep++, reads: unit.reads });
      continue;
    }
    const look = Math.max(0, looks.findIndex((l) => sameMarks(l, unit.marks)));
    const last = bits.at(-1);
    if (last && "text" in last && last.look === look) last.text += unit.text;
    else bits.push({ text: unit.text, look });
  }
  // "$14,200" in a cell of its own is the same in every language.
  return bits.some((b) => "text" in b && /\p{L}/u.test(b.text)) ? { n, where, bits } : null;
}

export const pieceText = (bits: readonly (TranslateBit | TranslatedBit)[]): string => bits.map((b) => ("text" in b ? b.text : "")).join("");

/** The document's pieces, as it stands: what's only suggested in isn't in it, and what's only suggested out is. */
export const translatePieces = (content: DocJSON): TranslatePiece[] =>
  linesIn(asRejected(content)).flatMap(({ node, where }, n) => pieceOf(node, n, where) ?? []);

/** The pieces, as the parts they're asked for in. */
export function translateParts(pieces: readonly TranslatePiece[]): TranslatePiece[][] {
  const parts: TranslatePiece[][] = [];
  let length = 0;
  for (const piece of pieces) {
    const size = pieceText(piece.bits).length;
    const part = parts.at(-1);
    if (part && length + size <= TRANSLATE_PART && part.length < TRANSLATE_PART_PIECES) {
      part.push(piece);
      length += size;
    } else {
      parts.push([piece]);
      length = size;
    }
  }
  return parts;
}

/* What of the original's figures the translation has. They're compared by what they're worth: "1,500.00" is "1.500,00". */

const MONTHS = "january february march april may june july august september october november december".split(" ");
/** Months a browser has no names for. */
const OWN_MONTHS: Partial<Record<LanguageId, string[]>> = { ht: "janvye fevriye mas avril me jen jiyè out septanm oktòb novanm desanm".split(" ") };
/** "1月", "1월" and "tháng 1" are January: a month by its number. */
const NUMBERED_MONTH = /(?<!\d)(1[0-2]|0?[1-9])\s?[月월]|tháng\s+(1[0-2]|0?[1-9])(?!\d)/giu;
const NUMBERS_ITS_MONTHS = /^(?:zh|ja|ko|vi)/;
const wordOf = (words: readonly string[]) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${words.join("|")})(?![\\p{L}\\p{M}])`, "iu");

/** Each month as a language writes it, alone and in a date; null where nothing here knows. */
function monthNames(language: LanguageId): RegExp[] | null {
  const own = OWN_MONTHS[language];
  if (own) return own.map((name) => wordOf([name]));
  const forms = [{ month: "long" }, { day: "numeric", month: "long" }].map((o) => new Intl.DateTimeFormat(language, { ...o, timeZone: "UTC" } as Intl.DateTimeFormatOptions));
  // Asked for a language it doesn't have, it answers in another.
  if (!forms[0]!.resolvedOptions().locale.startsWith(language === "tl" ? "fil" : language.slice(0, 2))) return null;
  return MONTHS.map((_, i) => wordOf(forms.map((f) => f.formatToParts(Date.UTC(2027, i, 8)).find((part) => part.type === "month")?.value ?? "-")));
}

const DATED = new RegExp(`\\b(${MONTHS.join("|")})\\s+\\d+|\\b\\d+(?:st|nd|rd|th)?\\s+(?:day\\s+)?(?:of\\s+)?(${MONTHS.join("|")})\\b`, "gi");
/** The dates in the original whose month the translation doesn't name. */
function monthsOff(before: string, after: string, language: LanguageId): string[] {
  const dates = [
    // "may 3" is a verb and a number.
    ...[...before.matchAll(DATED)].filter((m) => /^\p{Lu}/u.test(m[1] ?? m[2]!)).map((m) => ({ month: MONTHS.indexOf((m[1] ?? m[2]!).toLowerCase()), written: m[0] })),
    ...[...before.matchAll(NUMBERED_MONTH)].map((m) => ({ month: Number(m[1] ?? m[2]) - 1, written: m[0] })),
  ];
  if (!dates.length) return [];
  const names = NUMBERS_ITS_MONTHS.test(language) ? [] : monthNames(language);
  const numbered = new Set([...after.matchAll(NUMBERED_MONTH)].map((m) => Number(m[1] ?? m[2]) - 1));
  return dates.filter(({ month }) => !numbered.has(month) && names && !names[month]?.test(after)).map((d) => d.written);
}

interface Figure {
  key: string;
  written: string;
}
/** What a figure is worth, however its language writes it. Three digits after a lone mark are thousands: "14,200". */
function worth(written: string): string {
  const s = written.replace(/[\s'’]/g, "");
  const marks = s.replace(/\d/g, "");
  const mark = marks.at(-1);
  if (!mark) return s.replace(/^0+(?=\d)/, "");
  const [whole, part] = [s.slice(0, s.lastIndexOf(mark)), s.slice(s.lastIndexOf(mark) + 1)];
  const decimal = marks.length === 1 ? part.length !== 3 || /^0+$/.test(whole) : marks.indexOf(mark) === marks.length - 1;
  return `${(decimal ? whole : s).replace(/\D/g, "").replace(/^0+(?=\d)/, "")}${decimal ? `.${part}` : ""}`;
}
const figuresIn = (text: string): Figure[] =>
  [...text.replace(NUMBERED_MONTH, " ").matchAll(/\d+(?:[.,'’\s]\d{3}(?!\d))*(?:[.,]\d+)?/g)].map((m) => ({ key: worth(m[0]), written: m[0] }));

/** Amounts in a currency the original doesn't have. */
const signsOff = (before: string, after: string): string[] =>
  [...after.matchAll(/\p{Sc}\s?\d(?:[\d.,]*\d)?|\d(?:[\d.,]*\d)?\s?\p{Sc}/gu)].map((m) => m[0]).filter((amount) => !before.includes(/\p{Sc}/u.exec(amount)![0]));

/** A line to write on, and a placeholder in brackets. */
const BLANK = /_{3,}|\[[^\]]*\]/g;

/**
 * What one text has and the other doesn't: figures, each as often as it's missing, a currency, the month of a date and
 * a blank. `language` is what `after` is written in.
 */
export function figuresOff(before: string, after: string, language: LanguageId): string[] {
  const [was, is] = [before.normalize("NFKC"), after.normalize("NFKC")];
  const [had, has] = [figuresIn(was), figuresIn(is)];
  const without = (these: Figure[], those: Figure[]) => {
    const left = those.map((f) => f.key);
    return these.filter(({ key }) => {
      const at = left.indexOf(key);
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    });
  };
  const blanks = was.match(BLANK) ?? [];
  return [
    ...new Set([
      ...[...without(has, had), ...without(had, has)].map((f) => f.written),
      ...signsOff(was, is),
      ...monthsOff(was, is, language),
      ...(blanks.length === (is.match(BLANK) ?? []).length ? [] : [blanks[0] ?? "a blank"]),
    ]),
  ];
}

const START = 40;
/** How a line begins, to tell it by. */
const startOf = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= START ? line : `${line.slice(0, START).replace(/\s+\S*$/, "")}…`;
};
const flat = (text: string) => text.replace(/\s+/g, " ").trim();
const JOINS = new Set("a an and at by for in of on or the to v vs y e de del la las los el da do dos du des le les und von van der".split(" "));
/** A name, an address or a citation: every word that isn't a small one between names has a capital. */
const isName = (text: string) => (text.match(/[\p{L}\p{M}]+/gu) ?? []).every((w) => /^\p{Lu}/u.test(w) || JOINS.has(w));
const inMargin = ({ where }: Pick<TranslatePiece, "where">) => where === "header" || where === "footer";
/** Whether everything the line keeps is in its new words, once. */
const keepsAll = (piece: TranslatePiece, done: TranslatedPiece) => {
  const kept = (bits: readonly object[]) => bits.flatMap((b) => ("keep" in b ? [b.keep as number] : [])).sort((a, b) => a - b).join();
  return kept(piece.bits) === kept(done.bits);
};

/** A check in these quotes is how a line begins that's as it was in the original. */
const AS_WAS = "“";
export const staysAsWas = (check: string): boolean => check.startsWith(AS_WAS);

/**
 * What becomes of a piece: its new words, or null when it stays as it was, and what there is to check. One nothing came
 * back for stays, and so does a header or a footer with something to check: it can't carry a mark.
 */
function outcomeOf(piece: TranslatePiece, done: TranslatedPiece | undefined): { words: TranslatedPiece | null; checks: string[] } {
  const text = pieceText(piece.bits);
  const asWas = `${AS_WAS}${startOf(text)}”`;
  if (!done || done.left || !keepsAll(piece, done) || (inMargin(piece) && done.unsure?.length)) return { words: null, checks: [asWas] };
  // It came back as it went, and it isn't a name.
  const same = flat(pieceText(done.bits)) === flat(text) && !isName(text);
  return { words: done, checks: [...(done.unsure ?? []), ...(same ? [asWas] : [])] };
}

/** How many of the document's lines stay in the words they were in, in its text and in its headers and footers. */
export function translateLeft(content: DocJSON, translated: readonly TranslatedPiece[]): { lines: number; margins: number } {
  const done = new Map(translated.map((p) => [p.n, p]));
  const left = translatePieces(content).filter((piece) => outcomeOf(piece, done.get(piece.n)).checks.some(staysAsWas));
  const margins = left.filter(inMargin).length;
  return { lines: left.length - margins, margins };
}

/**
 * The translated document: this one, with the pieces' new words where the old ones were. `id` is the draft its
 * paragraphs are marked as (draft.ts): every one with words in it, since nobody has read any of them.
 */
export function translatedDocument(content: DocJSON, translated: readonly TranslatedPiece[], { language, id }: { language: LanguageId; id: string }): DocJSON {
  const standing = asRejected(content);
  const done = new Map(translated.map((p) => [p.n, p]));
  const pieces = new Map<DocJSON, TranslatePiece>();
  linesIn(standing).forEach(({ node, where }, n) => {
    const piece = pieceOf(node, n, where);
    if (piece) pieces.set(node, piece);
  });
  /** A line's own children, in their new words. */
  const lineOf = (node: DocJSON): DocJSON[] => {
    const piece = pieces.get(node);
    const got = piece && outcomeOf(piece, done.get(piece.n)).words;
    if (!got) return (node.content ?? []).map((child) => (child.type === FOOTNOTE ? withWords(child) : child));
    const units = unitsIn(node);
    const looks = looksIn(units);
    const kept = units.flatMap((u) => ("kept" in u ? [u.kept.type === FOOTNOTE ? withWords(u.kept) : u.kept] : []));
    const out: DocJSON[] = [];
    let last = -1;
    for (const bit of got.bits) {
      if ("keep" in bit) {
        out.push(kept[bit.keep]!);
        last = -1;
      } else if (bit.text) {
        const look = looks[bit.look] ? bit.look : 0;
        if (look === last) out.at(-1)!.text += bit.text;
        else out.push({ type: "text", text: bit.text, ...(looks[look]!.length ? { marks: looks[look] } : {}) });
        last = look;
      }
    }
    return out;
  };
  const withWords = (node: DocJSON): DocJSON => {
    if (!node.content) return node;
    if (node.type !== FOOTNOTE && !TEXT_BLOCK_TYPES.has(node.type ?? "")) return { ...node, content: node.content.map(withWords) };
    return { ...node, content: lineOf(node) };
  };
  /** The document's own text blocks are marked, each with what to check in it and in its notes. */
  const marked = (node: DocJSON): DocJSON => {
    if (!TEXT_BLOCK_TYPES.has(node.type ?? "")) return node.content ? { ...node, content: node.content.map(marked) } : node;
    const own = [node, ...(node.content ?? []).filter((c) => c.type === FOOTNOTE)].flatMap((line) => pieces.get(line) ?? []);
    const line = withWords(node);
    if (!own.length) return line;
    const checks = own.flatMap((piece) => outcomeOf(piece, done.get(piece.n)).checks);
    return { ...line, attrs: { ...line.attrs, [DRAFTED]: [...new Set(checks)], [DRAFT_ID]: id } };
  };
  const attrs: Record<string, unknown> = { ...standing.attrs, [LANGUAGE]: language };
  for (const attr of HEADER_FOOTER_ATTRS) {
    const own = attrs[attr] as DocJSON | null | undefined;
    if (own) attrs[attr] = withWords(own);
  }
  return { ...standing, attrs, ...(standing.content ? { content: standing.content.map(marked) } : {}) };
}

const NAMES = LANGUAGES.flatMap((l) => [l.name.toLowerCase(), ...("also" in l ? l.also : [])].map((name) => ({ id: l.id, name }))).sort((a, b) => b.name.length - a.name.length);
const AROUND_TRANSLATE = new Set(
  "a agreement all an can client contract copy could do doc document draft engagement english entire everything file for from give i in into it lease letter make me memo motion my need new notice of our please spector text the this to translate translated translating translation version want whole will would you your".split(" "),
);
/**
 * Whether what's asked is a translation of the whole document, and nothing else: "translate this into Spanish", "make a
 * Vietnamese version for the client". `language` is null when it doesn't say which.
 */
export function asksToTranslate(request: string): { language: LanguageId | null } | null {
  let asked = ` ${request.toLowerCase().replace(/[^\p{L}\p{N}()]+/gu, " ").trim()} `;
  // The language it's in says nothing about which it's to be in.
  for (const { name } of NAMES) asked = asked.replace(` from ${name} `, " ");
  const into = NAMES.find(({ name }) => asked.includes(` ${name} `));
  // "Polish this version" asks for something else.
  if (!/\btranslat/.test(asked) && !(into && new RegExp(` ${into.name.replace(/[()]/g, "\\$&")} (?:version|copy) |(?:version|copy) (?:in|into) ${into.name.replace(/[()]/g, "\\$&")} `).test(asked))) return null;
  if (into) asked = asked.replace(` ${into.name} `, " ");
  const words = asked.match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.every((w) => AROUND_TRANSLATE.has(w)) ? { language: into?.id ?? null } : null;
}

/** What the new document is called, until the person says otherwise. */
export const translatedTitle = (title: string, language: Pick<Language, "name">, max: number): string => {
  const end = ` (${language.name})`;
  return `${title.slice(0, max - end.length).trim()}${end}`;
};
