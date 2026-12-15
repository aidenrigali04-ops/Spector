/*
 * An agreement's sections, and what happens when one is picked up and put down somewhere else. A heading takes
 * everything under it; any other block moves alone. A section lands only between sections, never inside one, and the
 * signature block at the end stays at the end. When the sections were numbered in order, they still are afterwards,
 * and whatever text points at a number that changed is handed back to check: Spector never rewrites it.
 */
import { fieldsIn, type FieldKind } from "./fields";
import type { PMDoc, PMNode } from "./markup";
import { boldLead, isBold, LABEL_LENGTH, plainWordsOf, spaced, wordsOf } from "./places";

export interface Section {
  /** Its blocks: from its heading to just before `to`. */
  from: number;
  to: number;
  /** 1 to 3, a heading's; 4 and more, a paragraph that opens with its own heading in bold ("**2. Fees.** Our…"). */
  level: number;
  /** Its heading, as it reads: "Fees and billing", "2. Fees". */
  title: string;
}

/** A number a block opens with: "2." is [2], "2.1" is [2, 1]. Where its digits are, in the block's first piece of text. */
interface Num {
  path: number[];
  /** How it's written around the digits ("section|."), so "1." and "(Section) 1" are never one sequence. */
  style: string;
  at: number;
  length: number;
}

interface Head {
  level: number;
  title: string;
  /** Only its heading: what it says is under it. One set in bold at the start of its paragraph says more there. */
  bare: boolean;
}

const NUMBER = /^(\s*)(§\s*|section\s+|article\s+|paragraph\s+|clause\s+)?(\d{1,2}(?:\.\d{1,2})*)([.):]?)(?=\s|$)/i;

/** Its text, with one character standing for anything that isn't text. */
const textOf = (block: PMNode) => (block.content ?? []).map((n) => (n.type === "text" ? (n.text ?? "") : "￼")).join("");

function numberOf(block: PMNode, isHead: boolean): Num | null {
  if (block.type !== "heading" && block.type !== "paragraph") return null;
  const first = block.content?.[0];
  if (first?.type !== "text") return null;
  const text = textOf(block);
  const m = NUMBER.exec(text);
  if (!m || !text.slice(m[0].length).trim()) return null;
  const path = m[3]!.split(".").map(Number);
  // "30 days after…" is a sentence; "2. The Firm…" and "2.1 The Firm…" are numbered.
  if (!isHead && !m[2] && !m[4] && path.length === 1) return null;
  const at = m[1]!.length + (m[2]?.length ?? 0);
  if (at + m[3]!.length > (first.text ?? "").length) return null;
  return { path, style: `${(m[2] ?? "").trim().toLowerCase()}|${m[4] ?? ""}`, at, length: m[3]!.length };
}

/** A whole line of bold that opens with a number, as many letters set a heading: "**2. Fees**". */
function boldLine(block: PMNode): string | null {
  const inline = block.content ?? [];
  if (block.type !== "paragraph" || inline.length === 0 || !inline.every((n) => n.type === "text" && isBold(n))) return null;
  const text = spaced(textOf(block));
  return text.length <= 80 && numberOf(block, true) ? text : null;
}

const titleAt = (blocks: PMNode[]) => blocks[0]?.type === "heading";

function headsOf(blocks: PMNode[]): (Head | null)[] {
  const headed = blocks.some((b, i) => b.type === "heading" && i > 0);
  return blocks.map((b, i) => {
    if (b.type === "heading") return i === 0 ? null : { level: Math.min(3, Math.max(1, Number(b.attrs?.level ?? 2))), title: wordsOf(b, {}), bare: true };
    const lead = boldLead(b, {}, headed);
    const title = lead ?? boldLine(b);
    return title === null ? null : { level: 3 + (numberOf(b, true)?.path.length ?? 1), title, bare: lead === null };
  });
}

/** What's written over a signature: "IN WITNESS WHEREOF, the parties…", "Agreed and accepted.", or any line that leads into one. */
const SIGN_OFF = /^(in witness whereof|by signing (below|here|this)|signed|agreed|accepted|acknowledged)\b|[,:]$/i;

/** A sentence however short ("Invoices are due monthly."), not a name that ends in a full stop ("Acme Inc."). */
const isSentence = (text: string) =>
  /[.;?!]$/.test(text) && text.split(" ").slice(1).some((w) => /^[a-z]/.test(w) && !/^(and|of|the|for|de|von|van)$/.test(w));

/** Whether a block says something of the agreement's, rather than labelling a signature. */
function says(block: PMNode): boolean {
  if (block.type !== "paragraph") return true;
  const text = plainWordsOf(block);
  return (text.length > LABEL_LENGTH || isSentence(text)) && !SIGN_OFF.test(text);
}

const kindsIn = (block: PMNode): FieldKind[] => fieldsIn({ type: "doc", content: [block] }).map((f) => f.kind);

/** What a signer answers in the text itself: it belongs with the words above it, not with the signature below. */
const ANSWERS: FieldKind[] = ["initials", "checkbox", "text", "dropdown"];

/** Where the signature block begins in a run of blocks, or `to` when there's none. */
function signaturesFrom(blocks: PMNode[], from: number, to: number): number {
  const signs = (i: number) => !says(blocks[i]!) && kindsIn(blocks[i]!).includes("signature");
  let last = to - 1;
  while (last >= from && !signs(last)) last -= 1;
  if (last < from) return to;
  let start = last;
  for (let i = last; i >= from && !says(blocks[i]!); i -= 1) if (signs(i)) start = i;
  while (start > from && !says(blocks[start - 1]!) && !kindsIn(blocks[start - 1]!).some((k) => ANSWERS.includes(k))) start -= 1;
  return start;
}

/**
 * The agreement's sections, in order, each inside the one above it when its heading is smaller. The title isn't one,
 * nor is a heading with nothing under it but the signatures.
 */
export function sectionsOf(doc: PMDoc): Section[] {
  const blocks = doc.content;
  const heads = headsOf(blocks);
  const out: Section[] = [];
  heads.forEach((h, from) => {
    if (!h) return;
    let to = from + 1;
    while (to < blocks.length && !(heads[to] && heads[to]!.level <= h.level)) to += 1;
    // The signatures at the end, or before an exhibit, are the agreement's; a section that has its own signed keeps it.
    if (to === blocks.length || heads[to]?.level === 1) {
      const signed = signaturesFrom(blocks, from + 1, to);
      if (h.bare && signed === from + 1 && signed < to) return;
      to = signed;
    }
    out.push({ from, to, level: h.level, title: h.title });
  });
  return out;
}

/** A section's name without its number: "2. Fees" is "Fees". */
export const unnumbered = (title: string) => title.replace(/^(?:§\s*|section\s+|article\s+)?\d{1,2}(?:\.\d+)*[.):]?\s+/i, "");

/** The sections someone means by a name: the one called exactly that, with its number or without, else any whose heading says it. */
export function sectionsNamed(doc: PMDoc, name: string): Section[] {
  const plain = (text: string) => spaced(text).toLowerCase().replace(/[.:]$/, "");
  const all = sectionsOf(doc);
  for (const called of [
    (s: Section) => plain(s.title) === plain(name),
    (s: Section) => plain(unnumbered(s.title)) === plain(unnumbered(name)),
    (s: Section) => plain(s.title).includes(plain(name)),
  ]) {
    const found = all.filter(called);
    if (found.length > 0) return found;
  }
  return [];
}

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

/** The places between blocks where it can land (0 is before the first), in order, never where it already is. */
export function dropSpots(doc: PMDoc, grab: Grab): number[] {
  const spots = new Set<number>();
  if (grab.section) {
    const { level } = grab.section;
    for (const s of sectionsOf(doc)) {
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
}

const same = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => n === b[i]);
const counts = (values: number[], start: number) => values.every((v, i) => v === start + i);

/** The numbers once the blocks are in `order`, by old place. Only a sequence that ran in order is renumbered. */
function renumbered(blocks: PMNode[], order: number[]): Map<number, { was: Num; path: number[] }> {
  const heads = headsOf(blocks);
  const nodes = blocks.map((b, i) => {
    if (i === 0 && b.type === "heading") return null;
    const num = numberOf(b, heads[i] !== null);
    const level = heads[i]?.level ?? (num ? 10 + num.path.length : 0);
    return level ? { level, num } : null;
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
    const inOrder = [...groups].every(
      ([g, is]) => counts(is.map((i) => path(i).at(-1)!), 1) && (!dotted || (g >= 0 && is.every((i) => same(path(i).slice(0, -1), path(g))))),
    );
    runs.set(kind, inOrder ? "afresh" : null);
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
    else if (over && now.numbered === before.get(i)!.numbered && same(own.slice(0, -1), path(now.numbered))) next.set(i, [...over, own.at(-1)!]);
    else next.set(i, own);
  }
  const out = new Map<number, { was: Num; path: number[] }>();
  for (const [i, p] of next) if (!same(p, path(i))) out.set(i, { was: nodes[i]!.num!, path: p });
  return out;
}

const MENTION = /(?:\b(?:sections?|paragraphs?|articles?|clauses?)\s+|§§?\s*)\d{1,2}(?:\.\d{1,2})*(?:(?:\s*,\s*(?:and\s+|or\s+)?|\s+(?:and|or|to|through)\s+|\s*[-–]\s*)\d{1,2}(?:\.\d{1,2})*)*(?![\d.]*\d)/gi;

/** A line of text per block and list item, so nothing reads across two of them. */
function* linesOf(block: PMNode): Generator<string> {
  if (block.type === "paragraph" || block.type === "heading") yield textOf(block);
  else for (const child of block.content ?? []) yield* linesOf(child);
}

function rearranged(doc: PMDoc, order: number[]): Rearranged {
  const changed = renumbered(doc.content, order);
  const edits = [...changed]
    .map(([i, c]) => ({ block: order.indexOf(i), at: c.was.at, length: c.was.length, text: c.path.join(".") }))
    .sort((a, b) => a.block - b.block);

  const heads = headsOf(doc.content);
  const gone = doc.content.flatMap((b, i) => (order.includes(i) ? [] : (numberOf(b, heads[i] !== null) ?? [])));
  const old = new Set([...[...changed.values()].map((c) => c.was), ...gone].map((n) => n.path.join(".")));
  const mentions = new Set<string>();
  for (const i of old.size > 0 ? [...order].sort((a, b) => a - b) : []) {
    for (const line of linesOf(doc.content[i]!)) {
      for (const m of line.matchAll(MENTION)) {
        // "Section 2. Fees" is the section's own heading, not something pointing at it.
        const own = numberOf(doc.content[i]!, heads[i] !== null);
        if (own && m.index <= own.at && own.at < m.index + m[0].length) continue;
        const points = (m[0].match(/\d+(?:\.\d+)*/g) ?? []).some((n) => n.split(".").some((_, k, parts) => old.has(parts.slice(0, k + 1).join("."))));
        if (points) mentions.add(spaced(m[0]));
      }
    }
  }
  return { order, edits, mentions: [...mentions] };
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

/** Where the agreement's words end and its signatures begin: where something new goes when nothing says where. */
export function textEnd(doc: PMDoc): number {
  const blocks = doc.content;
  const signed = signaturesFrom(blocks, titleAt(blocks) ? 1 : 0, blocks.length);
  // "Signatures", over them and nothing else, is theirs.
  return signed < blocks.length && headsOf(blocks)[signed - 1]?.bare ? signed - 1 : signed;
}

/** Whether block `at` is one of the lines people sign on, or their heading. */
export function isSigning(doc: PMDoc, at: number): boolean {
  const from = textEnd(doc);
  return at >= from && doc.content.slice(from, at + 1).every((b, i) => !says(b) || i === 0);
}

/**
 * Where blocks go when they're put in after block `at`: straight after it, unless they bring a heading of their own.
 * Then it's after the section `at` is in, so what that section goes on to say is never left under the new heading,
 * nor a heading parted from its words.
 */
export function spotAfter(doc: PMDoc, nodes: PMNode[], at: number): number {
  const level = nodes[0] && headsOf([...doc.content, nodes[0]]).at(-1)?.level;
  if (!level) return at + 1;
  const sections = sectionsOf(doc);
  const edges = sections.filter((s) => s.level <= level).flatMap((s) => [s.from, s.to]).filter((i) => i > at);
  return edges.length > 0 ? Math.min(...edges) : (sections.find((s) => s.from <= at && at < s.to)?.to ?? at + 1);
}
