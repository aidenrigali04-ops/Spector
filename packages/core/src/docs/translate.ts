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
  /** Figures that aren't the original's, or that it has and this doesn't. */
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

/** The ways the words of a line look, the commonest first and then in order; a space's look is nobody's. */
function looksIn(node: DocJSON): Marks[] {
  const looks: { marks: Marks; size: number }[] = [];
  for (const child of node.content ?? []) {
    if (!isText(child)) continue;
    const marks = child.marks ?? [];
    const size = child.text.replace(/\s/g, "").length;
    const had = looks.find((l) => sameMarks(l.marks, marks));
    if (had) had.size += size;
    else looks.push({ marks, size });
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
  const looks = looksIn(node);
  const bits: TranslateBit[] = [];
  let keep = 0;
  for (const child of node.content ?? []) {
    if (!isText(child)) {
      bits.push({ keep: keep++, reads: readsAs(child) });
      continue;
    }
    const look = Math.max(0, looks.findIndex((l) => sameMarks(l, child.marks ?? [])));
    const last = bits.at(-1);
    if (last && "text" in last && last.look === look) last.text += child.text;
    else bits.push({ text: child.text, look });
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

const MONTHS = "january february march april may june july august september october november december".split(" ");
/** The numbers of the months a text names: "January 8" is "1月8日" in Chinese. */
const monthsIn = (text: string) => new Set([...text.matchAll(/\b\p{Lu}\p{L}+/gu)].map((m) => String(MONTHS.indexOf(m[0].toLowerCase()) + 1)));

interface Figure {
  key: string;
  written: string;
}
/** The figures in a text, by their digits: "1,500.00" is "1.500,00". */
const figuresIn = (text: string): Figure[] =>
  [...text.normalize("NFKC").matchAll(/\d+(?:[.,'’\s]\d{3}(?!\d))*(?:[.,]\d+)?/g)].map((m) => ({ key: m[0].replace(/\D/g, "").replace(/^0+(?=\d)/, ""), written: m[0] }));

/** Figures one text has and the other doesn't, each as often as it's missing. */
export function figuresOff(before: string, after: string): string[] {
  const [had, has] = [figuresIn(before), figuresIn(after)];
  const months = new Set([...monthsIn(before), ...monthsIn(after)]);
  const without = (these: Figure[], those: Figure[]) => {
    const left = those.map((f) => f.key);
    return these.filter(({ key }) => {
      const at = left.indexOf(key);
      if (at >= 0) left.splice(at, 1);
      return at < 0 && !months.has(key);
    });
  };
  return [...new Set([...without(has, had), ...without(had, has)].map((f) => f.written))];
}

/** Words of a line that stayed as it was: a name, an address, a citation. Longer, and it reads as missed. */
const NAME_WORDS = 8;
const START = 40;
/** How a line begins, to tell it by. */
const startOf = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= START ? line : `${line.slice(0, START).replace(/\s+\S*$/, "")}…`;
};

/** What in a translated piece there is to check; null when it needn't be read: nothing in it changed, and it's a name. */
function checksFor(piece: TranslatePiece, done: TranslatedPiece | undefined): string[] | null {
  const text = pieceText(piece.bits);
  if (done && !done.left && pieceText(done.bits) !== text) return done.unsure ?? [];
  return (text.match(/\p{L}+/gu) ?? []).length <= NAME_WORDS && !done?.left ? null : [`“${startOf(text)}”`];
}

/** How many pieces stayed in the language they were in. */
export const translateLeft = (pieces: readonly TranslatedPiece[]): number => pieces.filter((p) => p.left).length;

/**
 * The translated document: this one, with the pieces' new words where the old ones were. `id` is the draft its
 * paragraphs are marked as (draft.ts). A header's line can carry no mark, so one that isn't right stays as it was.
 */
export function translatedDocument(content: DocJSON, translated: readonly TranslatedPiece[], { language, id }: { language: LanguageId; id: string }): DocJSON {
  const standing = asRejected(content);
  const done = new Map(translated.map((p) => [p.n, p]));
  const pieces = new Map<DocJSON, TranslatePiece>();
  linesIn(standing).forEach(({ node, where }, n) => {
    const piece = pieceOf(node, n, where);
    if (piece) pieces.set(node, piece);
  });
  const usable = (piece: TranslatePiece) => {
    const got = done.get(piece.n);
    return got && !got.left && !((piece.where === "header" || piece.where === "footer") && got.unsure?.length) ? got : null;
  };
  /** A line's own children, in their new words. */
  const lineOf = (node: DocJSON): DocJSON[] => {
    const children = (node.content ?? []).map((child) => (child.type === FOOTNOTE ? withWords(child) : child));
    const piece = pieces.get(node);
    const got = piece && usable(piece);
    if (!got) return children;
    const looks = looksIn(node);
    const kept = children.filter((c) => !isText(c));
    const out: DocJSON[] = [];
    let last = -1;
    for (const bit of got.bits) {
      if ("keep" in bit) {
        if (kept[bit.keep]) out.push(kept[bit.keep]!);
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
    const checks = own.flatMap((piece) => checksFor(piece, done.get(piece.n)) ?? [null]);
    const line = withWords(node);
    if (!checks.some((c) => c !== null) && !own.some((piece) => checksFor(piece, done.get(piece.n)))) return line;
    return { ...line, attrs: { ...line.attrs, [DRAFTED]: [...new Set(checks.filter((c): c is string => c !== null))], [DRAFT_ID]: id } };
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
  // Into English is the one it says so for: "from English" names what it's in.
  const into = / (?:to|into|in) english /.test(asked) ? ({ id: "en" } as const) : NAMES.find(({ id, name }) => id !== "en" && asked.includes(` ${name} `));
  const verb = /\btranslat/.test(asked);
  if (!verb && !(into && /\b(?:version|copy)\b/.test(asked))) return null;
  // The language it's from can be named too, and says nothing about which it's to be in.
  if (into && "name" in into) asked = asked.replace(` ${into.name} `, " ");
  else if (into) for (const { name } of NAMES) asked = asked.replace(` from ${name} `, " ");
  const words = asked.match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.every((w) => AROUND_TRANSLATE.has(w)) ? { language: into?.id ?? null } : null;
}

/** What the new document is called, until the person says otherwise. */
export const translatedTitle = (title: string, language: Pick<Language, "name">, max: number): string => {
  const end = ` (${language.name})`;
  return `${title.slice(0, max - end.length).trim()}${end}`;
};
