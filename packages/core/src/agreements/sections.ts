/*
 * An agreement's sections, and what happens when one is picked up and put down somewhere else. A heading takes
 * everything under it; any other block moves alone. A section lands only between sections, never inside one, and the
 * signature block at the end stays at the end. When the sections were numbered in order, they still are afterwards,
 * and whatever text points at a number that changed is handed back to check: Spector never rewrites it.
 */
import { headsOf, numberOf, textOf, unnumbered, type Num } from "./headings";
import type { PMDoc, PMNode } from "./markup";
import { isBold, spaced } from "./places";
import { EXHIBIT, signatureBlocks, type SignatureBlock } from "./signature-block";
import type { VariableValues } from "./variables";

export { unnumbered } from "./headings";

export interface Section {
  /** Its blocks: from its heading to just before `to`. */
  from: number;
  to: number;
  /** How far in it is: 1 to 3 as a heading's, more for what's numbered in bold under one. */
  level: number;
  /** Its heading, as it reads: "Fees and billing", "2. Fees". */
  title: string;
}

const titleAt = (blocks: PMNode[]) => blocks[0]?.type === "heading";

/** The sections, with the signature blocks they stop at. */
function layout(doc: PMDoc, values: VariableValues = {}) {
  const blocks = doc.content;
  const heads = headsOf(blocks, values);
  const signed = signatureBlocks(blocks, heads);
  const sections = heads.flatMap((h, from): Section[] => {
    if (!h || signed.some((s) => from >= s.from && from < s.to)) return [];
    const end = signed.find((s) => s.from > from)?.from ?? blocks.length;
    let to = from + 1;
    while (to < end && !(heads[to] && heads[to]!.level <= h.level)) to += 1;
    return [{ from, to, level: h.level, title: h.title }];
  });
  return { heads, signed, sections };
}

/**
 * The agreement's sections, in order, each inside the one above it when its heading is smaller. The title isn't one,
 * nor is what's over the signatures.
 */
export const sectionsOf = (doc: PMDoc, values: VariableValues = {}): Section[] => layout(doc, values).sections;

/** The sections someone means by a name: the ones called exactly that, with their number or without. */
export function sectionsNamed(doc: PMDoc, name: string, values: VariableValues = {}): Section[] {
  const plain = (text: string) => spaced(text).toLowerCase().replace(/[.:]$/, "");
  const all = sectionsOf(doc, values);
  const called = all.filter((s) => plain(s.title) === plain(name));
  return called.length > 0 ? called : all.filter((s) => plain(unnumbered(s.title)) === plain(unnumbered(name)));
}

/** The sections whose heading only says a name somewhere: what to ask about when none is called that. */
export const sectionsLike = (doc: PMDoc, name: string, values: VariableValues = {}): Section[] =>
  sectionsOf(doc, values).filter((s) => s.title.toLowerCase().includes(spaced(name).toLowerCase()));

/** What's picked up: a section (its heading was), or one block. */
export interface Grab {
  from: number;
  to: number;
  section: Section | null;
}

/** What picking up block `index` takes: null for the title, which stays where it is. */
export function grabAt(doc: PMDoc, index: number): Grab | null {
  if (index < 0 || index >= doc.content.length || (index === 0 && titleAt(doc.content))) return null;
  const section = sectionsOf(doc).find((s) => s.from === index) ?? null;
  return section ? { from: section.from, to: section.to, section } : { from: index, to: index + 1, section: null };
}

/** The places between blocks where something new can go: anywhere after the title. */
export const openSpots = (doc: PMDoc): number[] =>
  Array.from({ length: doc.content.length + 1 }, (_, i) => i).slice(titleAt(doc.content) ? 1 : 0);

/** The signature blocks before a place: a section and where it's put down have the same ones before them. */
const past = (signed: SignatureBlock[], at: number) => signed.filter((s) => s.to <= at).length;

/**
 * The places between blocks where it can land (0 is before the first), in order, never where it already is. A
 * section stays on its side of the signatures: the agreement's before them, an exhibit's after.
 */
export function dropSpots(doc: PMDoc, grab: Grab): number[] {
  const spots = new Set<number>();
  if (grab.section) {
    const { level } = grab.section;
    const { sections, signed } = layout(doc);
    for (const s of sections) {
      if (past(signed, s.from) !== past(signed, grab.from)) continue;
      if (s.level === level) spots.add(s.from);
      if (s.level <= level) spots.add(s.to);
    }
  } else {
    for (const i of openSpots(doc)) spots.add(i);
  }
  return [...spots].filter((i) => i < grab.from || i > grab.to).sort((a, b) => a - b);
}

/** One step up or down from where it is: the spot Move up and Move down use, or null at the end of the road. */
export function nextSpot(doc: PMDoc, grab: Grab, way: "up" | "down"): number | null {
  const spots = dropSpots(doc, grab);
  return (way === "up" ? spots.filter((i) => i < grab.from).at(-1) : spots.find((i) => i > grab.to)) ?? null;
}

/** A number to write over: `length` characters at `at` in the first piece of text of block `block` (its new place). */
export interface NumberEdit {
  block: number;
  at: number;
  length: number;
  text: string;
}

/** The blocks in another order, or with some gone, and what that does to the numbers. */
export interface Rearranged {
  /** The blocks' old places, in their new order. */
  order: number[];
  edits: NumberEdit[];
  /** What the text says of a number that changed or went ("Section 3"), each once: for the writer to check. */
  mentions: string[];
  /** Some numbering reads wrong now and was left as it was, being no sequence Spector can count: "II.", "(b)". */
  uncounted: boolean;
}

const same = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => n === b[i]);
const counts = (values: number[], start: number) => values.every((v, i) => v === start + i);

/** A block that opens with something like a number, in whatever hand: "II.", "(b)", "Section 2.", a list going on from 4. */
const COUNTS = /^\s*(?:(?:§|section|article|paragraph|clause|part)\s+)?\(?(?:\d{1,2}(?:\.\d{1,2})*|[ivxlc]+|[a-z])[.):]/i;
const COUNTS_HEAD = /^\s*(?:section|article|part)\s+(?:\d|[ivxlc]+\b)/i;

/**
 * The numbers once the blocks are in `order`, by old place, and whether some that look like numbers were left wrong.
 * Only a sequence that ran in order is renumbered.
 */
function renumbered(blocks: PMNode[], order: number[]): { changed: Map<number, { was: Num; path: number[] }>; uncounted: boolean } {
  const heads = headsOf(blocks);
  const nodes = blocks.map((b, i) => {
    if (i === 0 && b.type === "heading") return null;
    const num = heads[i] ? heads[i]!.num : numberOf(b, false);
    const level = heads[i]?.level ?? (num ? 10 + num.path.length : 20);
    return { level, num };
  });
  // Each block's section, and the nearest numbered one it's in: what "2.1" counts from.
  const family = (places: number[]) => {
    const out = new Map<number, { parent: number; numbered: number }>();
    const stack: number[] = [];
    for (const i of places) {
      const node = nodes[i];
      if (!node) continue;
      while (stack.length > 0 && nodes[stack.at(-1)!]!.level >= node.level) stack.pop();
      out.set(i, { parent: stack.at(-1) ?? -1, numbered: stack.findLast((s) => nodes[s]!.num) ?? -1 });
      stack.push(i);
    }
    return out;
  };
  const before = family(blocks.map((_, i) => i));
  const after = family(order);

  const kinds = new Map<string, number[]>();
  const kindOf = (i: number) => `${nodes[i]!.level}|${nodes[i]!.num!.style}|${nodes[i]!.num!.path.length}`;
  nodes.forEach((n, i) => {
    if (n?.num) kinds.set(kindOf(i), [...(kinds.get(kindOf(i)) ?? []), i]);
  });
  const path = (i: number) => nodes[i]!.num!.path;
  /** How each kind of number runs: through the whole agreement from its first, afresh in each section, or not at all. */
  const runs = new Map<string, { whole: number } | "afresh" | null>();
  /** Kinds with gaps in them ("2.1", "2.3"), each still under its own section's number. */
  const follows = new Set<string>();
  for (const [kind, of] of kinds) {
    const dotted = path(of[0]!).length > 1;
    const start = path(of[0]!)[0]!;
    if (!dotted && counts(of.map((i) => path(i)[0]!), start)) {
      runs.set(kind, { whole: start });
      continue;
    }
    const groups = new Map<number, number[]>();
    for (const i of of) {
      const g = dotted ? before.get(i)!.numbered : before.get(i)!.parent;
      groups.set(g, [...(groups.get(g) ?? []), i]);
    }
    const under = (g: number, is: number[]) => !dotted || (g >= 0 && is.every((i) => same(path(i).slice(0, -1), path(g))));
    const ends = (is: number[]) => is.map((i) => path(i).at(-1)!);
    // One paragraph that opens "1.1" may be a figure: it takes two to be a sequence, unless it's a heading.
    const sure = !dotted || of.length > 1 || heads[of[0]!] !== null;
    runs.set(kind, sure && [...groups].every(([g, is]) => counts(ends(is), 1) && under(g, is)) ? "afresh" : null);
    if (sure && dotted && [...groups].every(([g, is]) => under(g, is) && ends(is).every((n, k) => k === 0 || n > ends(is)[k - 1]!))) follows.add(kind);
  }

  const next = new Map<number, number[]>();
  const counters = new Map<string, number>();
  const count = (key: string) => {
    counters.set(key, (counters.get(key) ?? 0) + 1);
    return counters.get(key)!;
  };
  for (const i of order) {
    if (!nodes[i]?.num) continue;
    const kind = kindOf(i);
    const run = runs.get(kind) ?? null;
    const now = after.get(i)!;
    const own = path(i);
    if (own.length === 1) {
      next.set(i, run === null ? own : run === "afresh" ? [count(`${kind}|${now.parent}`)] : [run.whole + count(kind) - 1]);
      continue;
    }
    const over = next.get(now.numbered);
    if (run === "afresh" && over) next.set(i, [...over, count(`${kind}|${now.numbered}`)]);
    // Out of order, it keeps its own count, and follows the section it's in when that one's number changes.
    else if (over && follows.has(kind) && now.numbered === before.get(i)!.numbered && same(own.slice(0, -1), path(now.numbered))) next.set(i, [...over, own.at(-1)!]);
    else next.set(i, own);
  }
  const changed = new Map<number, { was: Num; path: number[] }>();
  for (const [i, p] of next) if (!same(p, path(i))) changed.set(i, { was: nodes[i]!.num!, path: p });

  // What's left: anything else that counts, still right only where it runs on as it did from its first.
  const left = (i: number) => {
    const b = blocks[i]!;
    if (!nodes[i] || (nodes[i]!.num && runs.get(kindOf(i)))) return false;
    if (b.type === "orderedList") return true;
    return (b.type === "paragraph" || b.type === "heading") && (nodes[i]!.num !== null || COUNTS.test(textOf(b)) || (heads[i] !== null && COUNTS_HEAD.test(textOf(b))));
  };
  const grouped = (places: number[], family: typeof before) => {
    const out = new Map<number, number[]>();
    for (const i of places.filter(left)) out.set(family.get(i)!.parent, [...(out.get(family.get(i)!.parent) ?? []), i]);
    return out;
  };
  // Lists that each start at 1 don't count on from one another.
  const runsOn = (is: number[]) => is.some((i) => blocks[i]!.type !== "orderedList" || Number(blocks[i]!.attrs?.start ?? 1) > 1);
  const was = [...grouped(blocks.map((_, i) => i), before).values()];
  const uncounted =
    [...grouped(order, after).values()].some((is) => {
      const ran = was.find((g) => g.includes(is[0]!))!;
      return runsOn([...is, ...ran]) && !is.every((i, k) => i === ran[k]);
    }) ||
    // "1.1" still under what was Section 1, and is now 2.
    order.some((i) => {
      const { numbered } = before.get(i) ?? { numbered: -1 };
      return left(i) && nodes[i]!.num && numbered >= 0 && changed.has(numbered) && !changed.has(i) && same(path(i).slice(0, -1), path(numbered));
    });
  return { changed, uncounted };
}

/** What the text says of a number: "Section 3", "§ 4.2", "paragraphs 5 through 7". */
export const MENTION = /(?:\b(?:(?:sub-?)?sections?|(?:sub-?)?paragraphs?|articles?|(?:sub-?)?clauses?|secs?\.|paras?\.|arts?\.)\s*|§§?\s*)\d{1,2}(?:\.\d{1,2})*(?:(?:\s*,\s*(?:and\s+|or\s+)?|\s+(?:and|or|to|through)\s+|\s*[-–]\s*)\d{1,2}(?:\.\d{1,2})*)*(?![\d.]*\d)/gi;

/** A line of text per block and list item, so nothing reads across two of them. */
function* linesOf(block: PMNode): Generator<string> {
  if (block.type === "paragraph" || block.type === "heading") yield textOf(block);
  else for (const child of block.content ?? []) yield* linesOf(child);
}

function rearranged(doc: PMDoc, order: number[]): Rearranged {
  const { changed, uncounted } = renumbered(doc.content, order);
  const edits = [...changed]
    .map(([i, c]) => ({ block: order.indexOf(i), at: c.was.at, length: c.was.length, text: c.path.join(".") }))
    .sort((a, b) => a.block - b.block);

  const heads = headsOf(doc.content);
  const ownNumber = (i: number) => (heads[i] ? heads[i]!.num : numberOf(doc.content[i]!, false));
  const gone = doc.content.flatMap((_, i) => (order.includes(i) ? [] : (ownNumber(i) ?? [])));
  const old = new Set([...[...changed.values()].map((c) => c.was), ...gone].map((n) => n.path.join(".")));
  const mentions = new Set<string>();
  for (const i of old.size > 0 ? [...order].sort((a, b) => a - b) : []) {
    for (const line of linesOf(doc.content[i]!)) {
      for (const m of line.matchAll(MENTION)) {
        // "Section 2. Fees" is the section's own heading, not something pointing at it.
        const own = ownNumber(i);
        if (own && m.index <= own.at && own.at < m.index + m[0].length) continue;
        const points = (m[0].match(/\d+(?:\.\d+)*/g) ?? []).some((n) => n.split(".").some((_, k, parts) => old.has(parts.slice(0, k + 1).join("."))));
        if (points) mentions.add(spaced(m[0]));
      }
    }
  }
  return { order, edits, mentions: [...mentions], uncounted };
}

/** Puts `grab` down at `spot` (counted before it's picked up), or null when it can't go there. */
export function planMove(doc: PMDoc, grab: Grab, spot: number): Rearranged | null {
  if (!dropSpots(doc, grab).includes(spot)) return null;
  const taken = (i: number) => i >= grab.from && i < grab.to;
  const places = doc.content.map((_, i) => i);
  return rearranged(doc, [...places.filter((i) => i < spot && !taken(i)), ...places.filter(taken), ...places.filter((i) => i >= spot && !taken(i))]);
}

/** Takes `grab` out. */
export const planRemove = (doc: PMDoc, grab: Grab): Rearranged =>
  rearranged(doc, doc.content.map((_, i) => i).filter((i) => i < grab.from || i >= grab.to));

/** The agreement once it's rearranged. */
export function rearrange(doc: PMDoc, plan: Rearranged): PMDoc {
  const content = plan.order.map((i) => doc.content[i]!);
  for (const e of plan.edits) {
    const block = content[e.block]!;
    const [first, ...rest] = block.content!;
    const text = first!.text!;
    content[e.block] = { ...block, content: [{ ...first!, text: text.slice(0, e.at) + e.text + text.slice(e.at + e.length) }, ...rest] };
  }
  return { ...doc, content: content.length > 0 ? content : [{ type: "paragraph" }] };
}

/** Where the agreement's words end, before its signatures or its first exhibit: where something new goes when nothing says where. */
export function textEnd(doc: PMDoc): number {
  const { heads, signed } = layout(doc);
  const exhibit = heads.findIndex((h) => h !== null && EXHIBIT.test(unnumbered(h.title)));
  return signed[0]?.from ?? (exhibit < 0 ? doc.content.length : exhibit);
}

/** Where its signatures end: where one more signer's go. Its words' end, when nobody signs yet. */
export const signingEnd = (doc: PMDoc): number => layout(doc).signed[0]?.to ?? textEnd(doc);

/** Where the signatures block `at` is among begin, or null when it isn't one of the lines people sign on. */
export const signingFrom = (doc: PMDoc, at: number): number | null => layout(doc).signed.find((s) => at >= s.from && at < s.to)?.from ?? null;

/**
 * Where blocks go when they're put in after block `at`: straight after it, unless they bring a heading of their own.
 * Then it's after the section `at` is in, so what that section goes on to say is never left under the new heading,
 * nor a heading parted from its words; and never among the signatures.
 */
export function spotAfter(doc: PMDoc, nodes: PMNode[], at: number): number {
  const level = nodes[0] && headsOf([...doc.content, nodes[0]]).at(-1)?.level;
  if (!level) return at + 1;
  const { sections, signed } = layout(doc);
  const among = signed.find((s) => at >= s.from && at < s.to);
  if (among) return among.from;
  const near = sections.filter((s) => past(signed, s.from) === past(signed, at));
  const edges = near.filter((s) => s.level <= level).flatMap((s) => [s.from, s.to]).filter((i) => i > at);
  return edges.length > 0 ? Math.min(...edges) : (near.find((s) => s.from <= at && at < s.to)?.to ?? at + 1);
}

/**
 * Blocks set the way this agreement sets its sections: in a letter whose sections open in bold ("**Fees.** Our…"), a
 * clause that comes with a heading opens in bold too. Left as they are when one of its headings has no paragraph to open.
 */
export function inStyle(doc: PMDoc, nodes: PMNode[]): PMNode[] {
  const headed = doc.content.some((b, i) => b.type === "heading" && i > 0);
  if (headed || !headsOf(doc.content).some((h) => h && !h.bare)) return nodes;
  const opens = (i: number) => nodes[i]?.type === "heading" && (nodes[i]!.content?.length ?? 0) > 0;
  if (nodes.some((n, i) => n.type === "heading" && !(opens(i) && nodes[i + 1]?.type === "paragraph"))) return nodes;
  const set = nodes.flatMap((n, i) => {
    if (n.type === "heading") return [];
    if (i === 0 || !opens(i - 1)) return [n];
    const heading = nodes[i - 1]!;
    const words = [...heading.content!];
    const last = words.at(-1)!;
    if (last.type !== "text") words.push({ type: "text", text: "." });
    else if (!/[.:?!]\s*$/.test(last.text ?? "")) words[words.length - 1] = { ...last, text: `${(last.text ?? "").trimEnd()}.` };
    const bold = words.map((c) => (c.type === "text" && !isBold(c) ? { ...c, marks: [...(c.marks ?? []), { type: "bold" }] } : c));
    return [{ ...n, content: [...bold, { type: "text", text: " " }, ...(n.content ?? [])] }];
  });
  // Only when each still opens a section: one that reads as nothing more than bold text is better left a heading.
  const opened = headsOf([...doc.content, ...set]).slice(doc.content.length).filter(Boolean).length;
  return opened === nodes.filter((n) => n.type === "heading").length ? set : nodes;
}
