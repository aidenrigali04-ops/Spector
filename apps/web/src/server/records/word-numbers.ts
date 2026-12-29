import { attr, kid, kids, type XmlElement } from "@/server/docs/word/xml";

/*
 * The numbers Word prints before its paragraphs ("Section 1.01", "(a)", "ARTICLE IV"), worked out from the file's own
 * numbering. A Word file never holds them as text, and lawyers cite and search for them, so a record keeps them as
 * printed. (Docs' own reader, server/docs/word/read-docx.ts, turns them into the numbering Docs has instead.)
 */

const on = (el: XmlElement | undefined): boolean => Boolean(el) && !["0", "false", "off"].includes(attr(el, "val") ?? "1");
export const whole = (value: string | undefined): number | undefined => {
  const n = Number(value);
  return value !== undefined && Number.isInteger(n) ? n : undefined;
};
/** A name that others point to something by. Word's are short; a very long one is passed over, since each look-up would take its length. */
export const nameIn = (el: XmlElement | undefined, attribute: string): string | undefined => {
  const name = attr(el, attribute);
  return name !== undefined && name.length <= 255 ? name : undefined;
};
/** How numbers are written, by Word's name for it: those are short too. */
export const formatIn = (el: XmlElement | undefined): string | undefined => attr(el, "val")?.slice(0, 40);

interface Level<Look> {
  format: string;
  text: string;
  start: number;
  /** The level (from 1) whose use starts this one again; 0 is never. Any level above it, when the file doesn't say. */
  restart?: number;
  /** Roman numbers, letters and words in it are written 1, 2, 3. A zero in front stays: "Section 1.01". */
  legal: boolean;
  /** The paragraph style that is this level. */
  style?: string;
  after: string;
  look: Look;
}

interface List<Look> {
  /** The definition its counts are kept under: lists that share one go on from each other. */
  id: string;
  levels: Map<number, Level<Look>>;
  /** Where a level starts in this list, whatever the definition says. */
  starts: Map<number, number>;
}

export interface NumberLabel<Look> {
  text: string;
  /** What stands between it and the paragraph: a space, or nothing. */
  after: string;
  bullet: boolean;
  /** The number's own look (all caps, hidden, its font). */
  look: Look;
}

function readLevel<Look>(lvl: XmlElement, look: (rPr: XmlElement | undefined) => Look, spend: (much: number) => void): Level<Look> {
  // Word writes a format of its own making ("001, 002, 003, …") beside the nearest standard one.
  const custom = kid(lvl, "AlternateContent");
  const format = kid(lvl, "numFmt") ?? kid(kid(custom, "Choice"), "numFmt") ?? kid(kid(custom, "Fallback"), "numFmt");
  const zeros = attr(format, "val") === "custom" ? /^0+1\b/.exec(attr(format, "format") ?? "")?.[0].length : undefined;
  const text = attr(kid(lvl, "lvlText"), "val") ?? "";
  spend(100 * (1 + text.length));
  return {
    format: zeros ? `zeros:${zeros}` : (formatIn(format) ?? "decimal"),
    text,
    start: whole(attr(kid(lvl, "start"), "val")) ?? 0,
    restart: whole(attr(kid(lvl, "lvlRestart"), "val")),
    legal: on(kid(lvl, "isLgl")),
    style: attr(kid(lvl, "pStyle"), "val"),
    after: attr(kid(lvl, "suff"), "val") === "nothing" ? "" : " ",
    look: look(kid(lvl, "rPr")),
  };
}

/** What stays as it is where every other number is written 1, 2, 3. */
const KEPT = /^(?:none|decimalZero|zeros:\d+)$/;

/** Which of a list's nine levels an element is about. */
function levelOf(el: XmlElement): number | undefined {
  const i = whole(attr(el, "ilvl"));
  return i !== undefined && i >= 0 && i <= 8 ? i : undefined;
}

/**
 * A Word file's lists, counted in the order its paragraphs come. What a level says is read once, for all the paragraphs
 * that have it, and lists without anything of their own share their definition's levels.
 */
export class WordNumbers<Look> {
  private readonly lists = new Map<string, List<Look>>();
  /** By definition: each level's number now, for the levels in use. */
  private readonly counts = new Map<string, Map<number, number>>();
  /** The lists' levels that have begun, for those that start again at a number of their own. */
  private readonly begun = new Set<string>();

  /**
   * `listOfStyle` gives the list a numbering style names: some definitions are only a pointer to one. `look` reads a
   * number's look, and `spend` counts what's gone over again for each paragraph.
   */
  constructor(
    root: XmlElement | undefined,
    listOfStyle: (style: string) => string | undefined,
    look: (rPr: XmlElement | undefined) => Look,
    private readonly spend: (much: number) => void,
  ) {
    const definitions = new Map<string, { levels: Map<number, Level<Look>>; link?: string }>();
    for (const a of kids(root, "abstractNum")) {
      const id = nameIn(a, "abstractNumId");
      if (id === undefined) continue;
      spend(100);
      const levels = new Map<number, Level<Look>>();
      for (const lvl of kids(a, "lvl")) {
        const i = levelOf(lvl);
        if (i !== undefined) levels.set(i, readLevel(lvl, look, spend));
      }
      definitions.set(id, { levels, link: nameIn(kid(a, "numStyleLink"), "val") });
    }
    const nums = new Map<string, { id: string; overrides: XmlElement[] }>();
    for (const n of kids(root, "num")) {
      const id = nameIn(n, "numId");
      if (id !== undefined) nums.set(id, { id: nameIn(kid(n, "abstractNumId"), "val") ?? "", overrides: kids(n, "lvlOverride") });
    }
    const none = { levels: new Map<number, Level<Look>>(), starts: new Map<number, number>() };
    for (const [numId, num] of nums) {
      spend(100);
      let { id } = num;
      for (let hop = 0; hop < 5 && definitions.get(id)?.link; hop++) {
        const next = nums.get(listOfStyle(definitions.get(id)!.link!) ?? "")?.id;
        if (!next || next === id) break;
        id = next;
      }
      const shared = definitions.get(id)?.levels ?? none.levels;
      const list = { id, levels: shared, starts: none.starts };
      for (const over of num.overrides) {
        const i = levelOf(over);
        if (i === undefined) continue;
        const lvl = kid(over, "lvl");
        if (lvl) {
          if (list.levels === shared) list.levels = new Map(shared);
          list.levels.set(i, readLevel(lvl, look, spend));
        }
        const start = whole(attr(kid(over, "startOverride"), "val"));
        if (start !== undefined) {
          if (list.starts === none.starts) list.starts = new Map();
          list.starts.set(i, start);
        }
      }
      this.lists.set(numId, list);
    }
  }

  /** The level a paragraph style is in a list, when the list has one for it. */
  levelOfStyle(numId: string, style: string): number | undefined {
    for (const [i, level] of this.lists.get(numId)?.levels ?? []) if (level.style === style) return i;
    return undefined;
  }

  /** Starts every list again: a header's numbers don't go on from the text's. */
  restart() {
    this.counts.clear();
    this.begun.clear();
  }

  /** Counts one more paragraph of a list and gives what Word prints before it. Null when that is nothing. */
  next(numId: string, at: number): NumberLabel<Look> | null {
    const list = this.lists.get(numId);
    const level = list?.levels.get(at);
    if (!list || !level) return null;
    this.spend(level.text.length);
    let counts = this.counts.get(list.id);
    if (!counts) this.counts.set(list.id, (counts = new Map()));
    const startOf = (i: number) => list.starts.get(i) ?? list.levels.get(i)?.start ?? 1;
    const key = `${numId}:${at}`;
    const now = counts.get(at);
    counts.set(at, now === undefined || (list.starts.has(at) && !this.begun.has(key)) ? startOf(at) : now + 1);
    this.begun.add(key);
    for (const [i, below] of list.levels) if (i > at && at < (below.restart ?? i)) counts.delete(i);

    if (level.format === "bullet") return { text: level.text, after: level.after, bullet: true, look: level.look };
    const text = level.text.replace(/%([1-9])/g, (_, n: string) => {
      const i = Number(n) - 1;
      const format = list.levels.get(i)?.format ?? "decimal";
      const number = i > at ? "" : formatNumber(counts.get(i) ?? startOf(i), level.legal && !KEPT.test(format) ? "decimal" : format);
      this.spend(number.length + 30);
      return number;
    });
    return text.trim() ? { text, after: level.after, bullet: false, look: level.look } : null;
  }
}

const ROMAN: [number, string][] = [
  [1000, "M"],
  [900, "CM"],
  [500, "D"],
  [400, "CD"],
  [100, "C"],
  [90, "XC"],
  [50, "L"],
  [40, "XL"],
  [10, "X"],
  [9, "IX"],
  [5, "V"],
  [4, "IV"],
  [1, "I"],
];
const ONES = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen",
  "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const ORDINALS: Record<string, string> = {
  one: "first",
  two: "second",
  three: "third",
  five: "fifth",
  eight: "eighth",
  nine: "ninth",
  twelve: "twelfth",
};
const CHICAGO = ["*", "†", "‡", "§"];

function roman(n: number): string {
  let out = "";
  for (const [value, letters] of ROMAN) {
    out += letters.repeat(Math.floor(n / value));
    n %= value;
  }
  return out;
}

/** a … z, then aa, bb, cc: Word repeats the letter. */
const letters = (n: number) => String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1);

function inWords(n: number): string {
  if (n < 20) return ONES[n]!;
  if (n < 100) return TENS[Math.floor(n / 10)]! + (n % 10 ? `-${ONES[n % 10]}` : "");
  const [unit, name] = n < 1000 ? [100, "hundred"] : [1000, "thousand"];
  return `${inWords(Math.floor(n / unit))} ${name}${n % unit ? ` ${inWords(n % unit)}` : ""}`;
}

function inOrder(words: string): string {
  const last = /[a-z]+$/.exec(words)![0];
  return words.slice(0, -last.length) + (ORDINALS[last] ?? (last.endsWith("y") ? `${last.slice(0, -1)}ieth` : `${last}th`));
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function suffix(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return "th";
  return ["th", "st", "nd", "rd"][n % 10] ?? "th";
}

/** One number as one of Word's formats writes it; 1, 2, 3 for a format that isn't one a US law office uses. */
export function formatNumber(n: number, format: string): string {
  if (format === "none") return "";
  if (format === "decimalZero") return n < 10 ? `0${n}` : String(n);
  if (format.startsWith("zeros:")) return String(n).padStart(Math.min(Number(format.slice(6)), 10), "0");
  if (format === "numberInDash") return `- ${n} -`;
  if (n < 1 || n > 32_767) return String(n);
  switch (format) {
    case "upperRoman":
      return roman(n);
    case "lowerRoman":
      return roman(n).toLowerCase();
    case "upperLetter":
      return n <= 780 ? letters(n).toUpperCase() : String(n);
    case "lowerLetter":
      return n <= 780 ? letters(n) : String(n);
    case "ordinal":
      return `${n}${suffix(n)}`;
    case "cardinalText":
      return capital(inWords(n));
    case "ordinalText":
      return capital(inOrder(inWords(n)));
    case "hex":
      return n.toString(16).toUpperCase();
    case "chicago":
      return CHICAGO[(n - 1) % 4]!.repeat(Math.min(Math.floor((n - 1) / 4) + 1, 10));
    case "decimalEnclosedParen":
      return `(${n})`;
    case "decimalEnclosedFullstop":
      return `${n}.`;
    default:
      return String(n);
  }
}
