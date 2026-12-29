import type { DocJSON } from "./build";
import { TEXT_BLOCK_TYPES } from "./text";

/*
 * Legal numbering, computed and never typed. A list item's or a heading's number is never in its
 * text: it's worked out here from the document's structure, and the editor draws it beside the text
 * (components/docs/extensions/numbering.ts). So adding, removing, moving or re-levelling an item
 * renumbers everything after it, and undo puts every number back.
 *
 * What a document stores is only this: each ordered list's `scheme` (none is `decimal`), `start` (a
 * number to restart at, or null) and `continues` (number on from the previous list in the same
 * scheme), and the document's `headingNumbering` (a scheme, or null for none).
 *
 * - An ordered list nested directly in an item of an ordered list is that list's next level, in its
 *   scheme. Any other ordered list is a list of its own: one in a bullet list numbers on its own.
 * - A list of its own starts at its `start`, or numbers on from the previous list in its scheme when
 *   it `continues`, or starts at 1.
 * - With heading numbering on, Heading 1 to 3 are levels 1 to 3 of its scheme (Title and Subtitle are
 *   paragraphs, never numbered). Under a numbered heading, the lists in the headings' scheme share one
 *   sequence one level deeper ("1.1", "1.2" under "1."; "(a)" under "1.1") until the next heading,
 *   unless one restarts, and the next heading goes on from them ("1.3" after "1.1" and "1.2"), so no
 *   number is used twice. A list in another scheme numbers on its own.
 * - A skipped level counts from 1 where a label shows it (a Heading 2 before any Heading 1 is "1.1"),
 *   and the next one at that level goes on from there ("2.").
 */

export type NumberingScheme = "decimal" | "legal" | "multilevel" | "outline";

/** How deep a list numbers: deeper items take this level's label. */
export const MAX_LEVEL = 9;

type Format = "decimal" | "lower-alpha" | "upper-alpha" | "lower-roman" | "upper-roman";

/** How a level writes its number: 1, a, A, i or I. */
export type NumberFormat = Format;

interface LevelStyle {
  format: Format;
  /** After the number ("1."), around it ("(a)"), or neither ("1.1"). */
  wrap: "dot" | "parens" | "none";
  /** The levels above come first, joined by dots: "1.1", "1.1.1.". */
  chain?: true;
}

interface SchemeStyle {
  levels: readonly LevelStyle[];
  /** Levels past the list repeat its last this-many, in turn. */
  cycle: number;
}

const STYLES: Record<NumberingScheme, SchemeStyle> = {
  // 1. a. i., Google Docs' default.
  decimal: {
    levels: [
      { format: "decimal", wrap: "dot" },
      { format: "lower-alpha", wrap: "dot" },
      { format: "lower-roman", wrap: "dot" },
    ],
    cycle: 3,
  },
  // 1. 1.1 (a) (i) (A) (1), then (a) (i) (A) (1) again.
  legal: {
    levels: [
      { format: "decimal", wrap: "dot" },
      { format: "decimal", wrap: "none", chain: true },
      { format: "lower-alpha", wrap: "parens" },
      { format: "lower-roman", wrap: "parens" },
      { format: "upper-alpha", wrap: "parens" },
      { format: "decimal", wrap: "parens" },
    ],
    cycle: 4,
  },
  // 1. 1.1. 1.1.1. …
  multilevel: { levels: [{ format: "decimal", wrap: "dot", chain: true }], cycle: 1 },
  // I. A. 1. a. (1) (a), then (1) (a) again.
  outline: {
    levels: [
      { format: "upper-roman", wrap: "dot" },
      { format: "upper-alpha", wrap: "dot" },
      { format: "decimal", wrap: "dot" },
      { format: "lower-alpha", wrap: "dot" },
      { format: "decimal", wrap: "parens" },
      { format: "lower-alpha", wrap: "parens" },
    ],
    cycle: 2,
  },
};

const SCHEME_IDS = [
  "decimal",
  "legal",
  "multilevel",
  "outline",
] as const satisfies readonly NumberingScheme[];

const NAMES: Record<NumberingScheme, string> = {
  decimal: "Decimal",
  legal: "Legal",
  multilevel: "Multilevel",
  outline: "Outline",
};

/** A scheme, or null when it isn't one (none set, or a stored value this code doesn't know). */
export function parseScheme(value: unknown): NumberingScheme | null {
  return (SCHEME_IDS as readonly unknown[]).includes(value) ? (value as NumberingScheme) : null;
}

/** The biggest number a list restarts at. */
const MAX_START = 999_999;

/** A list's restart number: a whole number from 1, or null for none. */
export function parseStart(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_START
    ? value
    : null;
}

function levelStyle(scheme: NumberingScheme, level: number): LevelStyle {
  const { levels, cycle } = STYLES[scheme];
  if (level <= levels.length) return levels[level - 1]!;
  return levels[levels.length - cycle + ((level - levels.length - 1) % cycle)]!;
}

/**
 * How a scheme draws level `level` (1 to MAX_LEVEL): its number's format, what's around it, and whether the levels
 * above come first ("1.1"). What a Word file's list levels are written from (apps/web server/docs/word).
 */
export function numberingLevel(
  scheme: NumberingScheme,
  level: number,
): { format: NumberFormat; wrap: "dot" | "parens" | "none"; chain: boolean } {
  const style = levelStyle(scheme, Math.min(MAX_LEVEL, Math.max(1, Math.round(level))));
  return { format: style.format, wrap: style.wrap, chain: style.chain === true };
}

/** a … z, then aa … zz, as Google Docs and Word count; past ten letters, the number. */
function alpha(n: number): string {
  if (n > 26 * 10) return String(n);
  return String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.ceil(n / 26));
}

const ROMAN: [number, string][] = [
  [1000, "m"],
  [900, "cm"],
  [500, "d"],
  [400, "cd"],
  [100, "c"],
  [90, "xc"],
  [50, "l"],
  [40, "xl"],
  [10, "x"],
  [9, "ix"],
  [5, "v"],
  [4, "iv"],
  [1, "i"],
];

/** i, ii, iii …; from 4,000 on, the number. */
function roman(n: number): string {
  if (n >= 4000) return String(n);
  let rest = n;
  let out = "";
  for (const [value, letters] of ROMAN)
    while (rest >= value) {
      out += letters;
      rest -= value;
    }
  return out;
}

function formatNumber(n: number, format: Format): string {
  if (n < 1 || format === "decimal") return String(n);
  if (format === "lower-alpha") return alpha(n);
  if (format === "upper-alpha") return alpha(n).toUpperCase();
  if (format === "lower-roman") return roman(n);
  return roman(n).toUpperCase();
}

/**
 * A label from its counters: the count at each level from the first, so its length is the level
 * (1 to MAX_LEVEL; a longer one is read to MAX_LEVEL). [2, 3] in `legal` is "2.3"; [2, 3, 1] is "(a)".
 */
export function levelLabel(scheme: NumberingScheme, counters: readonly number[]): string {
  const level = Math.min(MAX_LEVEL, Math.max(1, counters.length));
  const style = levelStyle(scheme, level);
  const number = style.chain
    ? counters
        .slice(0, level)
        .map((n) => formatNumber(n, style.format))
        .join(".")
    : formatNumber(counters[level - 1] ?? 1, style.format);
  return style.wrap === "dot" ? `${number}.` : style.wrap === "parens" ? `(${number})` : number;
}

/** "1. 1.1 (a)": a scheme's first three levels, as the menus show it. */
function sampleOf(scheme: NumberingScheme): string {
  return [[1], [1, 1], [1, 1, 1]].map((counters) => levelLabel(scheme, counters)).join(" ");
}

/** Each scheme's name and its first three levels, in the menus' order. */
export const NUMBERING_SCHEMES: readonly {
  id: NumberingScheme;
  label: string;
  sample: string;
}[] = SCHEME_IDS.map((id) => ({ id, label: NAMES[id], sample: sampleOf(id) }));

/** Each scheme's sample: what its menu item says. */
export const NUMBERING_SAMPLES = Object.fromEntries(
  NUMBERING_SCHEMES.map((s) => [s.id, s.sample]),
) as Record<NumberingScheme, string>;

/** A heading's level for numbering: Heading 1 to 3, as the outline reads it. */
export function headingLevelOf(value: unknown): 1 | 2 | 3 {
  const level = Math.round(Number(value));
  return Number.isFinite(level) ? (Math.min(3, Math.max(1, level)) as 1 | 2 | 3) : 1;
}

/**
 * A skipped level counts from 1 where the label shows it, and stays counted, so the next one at that
 * level is 2: "1.1" for a Heading 2 before any Heading 1, then "2." for the Heading 1 after it.
 */
function countSkipped(scheme: NumberingScheme, counters: number[]): void {
  if (!levelStyle(scheme, Math.min(MAX_LEVEL, counters.length)).chain) return;
  for (let i = 0; i < counters.length - 1; i++) if (counters[i] === 0) counters[i] = 1;
}

/** A numbered block: a list item, or a heading when heading numbering is on. */
export interface NumberedBlock<At> {
  /** Where it is, as the tree says: a position in the editor's document, a node in DocJSON. */
  at: At;
  kind: "item" | "heading";
  /** 1 to MAX_LEVEL: a heading's level, or an item's level in its scheme (headings' levels included). */
  level: number;
  label: string;
  /** Its number at its own level, whatever the scheme draws it as: 3 for "3.", "(c)" and "2.3". */
  count: number;
}

/**
 * How the numbering reads a document, so the same rules number DocJSON (seeds, tests, the outline)
 * and the editor's own ProseMirror document.
 */
export interface NumberingTree<Node, At> {
  type(node: Node): string | undefined;
  attr(node: Node, name: string): unknown;
  /** Visits each child of `node`, which is at `at`, in order, with where each child is. */
  children(node: Node, at: At, visit: (child: Node, at: At) => void): void;
}

const ORDERED_LIST = "orderedList";
const LIST_ITEM = "listItem";
const HEADING = "heading";
/** A table's cells: each numbers on its own (below). */
const CELLS = new Set(["tableCell", "tableHeader"]);

/** Every numbered block of a document, in document order, with its label. */
export function numberTree<Node, At>(
  root: Node,
  rootAt: At,
  tree: NumberingTree<Node, At>,
): NumberedBlock<At>[] {
  const out: NumberedBlock<At>[] = [];
  const headingScheme = parseScheme(tree.attr(root, "headingNumbering"));
  const headingCounters: number[] = [];
  // The lists in the headings' scheme under the last numbered heading: its counters, and theirs.
  let section: { prefix: number[]; counters: number[] } | null = null;
  // Where each scheme's last list of its own left off, for a list that continues it.
  let last = new Map<NumberingScheme, number[]>();
  // How many table cells the walk is inside.
  let cells = 0;

  const visit = (node: Node, at: At): void => {
    const type = tree.type(node);
    if (type && CELLS.has(type)) {
      // A cell's lists number on their own: no heading's section reaches in, no sequence runs into a
      // cell or out of one, and after the table everything goes on as if it weren't there. A heading
      // in a cell isn't numbered.
      const outside = { section, last };
      section = null;
      last = new Map();
      cells++;
      tree.children(node, at, visit);
      cells--;
      ({ section, last } = outside);
      return;
    }
    if (type === HEADING) {
      if (!headingScheme || cells > 0) return;
      const level = headingLevelOf(tree.attr(node, "level"));
      // The lists under the last heading went on in its sequence: this heading goes on from them.
      if (section) headingCounters.splice(0, Infinity, ...section.prefix, ...section.counters);
      headingCounters.length = Math.min(headingCounters.length, level);
      while (headingCounters.length < level) headingCounters.push(0);
      headingCounters[level - 1]! += 1;
      countSkipped(headingScheme, headingCounters);
      out.push({ at, kind: "heading", level, label: levelLabel(headingScheme, headingCounters), count: headingCounters[headingCounters.length - 1]! });
      section = { prefix: [...headingCounters], counters: [] };
      return;
    }
    if (type && TEXT_BLOCK_TYPES.has(type)) return;
    if (type === ORDERED_LIST) return listOfItsOwn(node, at);
    tree.children(node, at, visit);
  };

  const listOfItsOwn = (list: Node, at: At): void => {
    const scheme = parseScheme(tree.attr(list, "scheme")) ?? "decimal";
    const start = parseStart(tree.attr(list, "start"));
    if (section && scheme === headingScheme) {
      if (start !== null) section.counters.splice(0, Infinity, start - 1);
      return items(list, at, scheme, section.prefix, section.counters, 1);
    }
    const before = start === null && tree.attr(list, "continues") === true && last.get(scheme);
    const counters = before ? [...before] : [(start ?? 1) - 1];
    items(list, at, scheme, [], counters, 1);
    last.set(scheme, counters);
  };

  const items = (
    list: Node,
    at: At,
    scheme: NumberingScheme,
    prefix: number[],
    counters: number[],
    depth: number,
  ): void => {
    // Past the deepest level, items share its counter.
    const index = Math.min(depth, MAX_LEVEL - prefix.length) - 1;
    tree.children(list, at, (item, itemAt) => {
      if (tree.type(item) !== LIST_ITEM) return visit(item, itemAt);
      counters.length = Math.min(counters.length, index + 1);
      while (counters.length <= index) counters.push(0);
      counters[index]! += 1;
      const all = [...prefix, ...counters];
      countSkipped(scheme, all);
      // What a skipped level now counts as stays counted, in the list or under its heading.
      for (let i = 0; i < all.length; i++)
        if (i < prefix.length) prefix[i] = all[i]!;
        else counters[i - prefix.length] = all[i]!;
      out.push({ at: itemAt, kind: "item", level: all.length, label: levelLabel(scheme, all), count: all[all.length - 1]! });
      tree.children(item, itemAt, (child, childAt) => {
        if (tree.type(child) !== ORDERED_LIST) return visit(child, childAt);
        const nested = Math.min(depth + 1, MAX_LEVEL - prefix.length) - 1;
        const start = parseStart(tree.attr(child, "start"));
        if (start !== null) counters.splice(nested, Infinity, start - 1);
        items(child, childAt, scheme, prefix, counters, depth + 1);
      });
    });
  };

  tree.children(root, rootAt, visit);
  return out;
}

const JSON_TREE: NumberingTree<DocJSON, DocJSON> = {
  type: (node) => node.type,
  attr: (node, name) => node.attrs?.[name],
  children: (node, _at, visit) => {
    for (const child of node.content ?? []) visit(child, child);
  },
};

/** The numbering of a document's content: each numbered block is its own node. */
export function numberDocument(content: DocJSON): NumberedBlock<DocJSON>[] {
  return numberTree(content, content, JSON_TREE);
}
