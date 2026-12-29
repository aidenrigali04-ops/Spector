import type { RecordLink } from "../ai-records";
import type { DocJSON } from "./build";
import { diffTexts, type DiffPart } from "./diff";
import { STAND_IN } from "./find";
import { FOOTNOTE } from "./footnotes";
import { changeOf, type DocPassageRun, type PassageLink } from "./passages";
import { inlineText, TEXT_BLOCK_TYPES } from "./text";

/*
 * Rewriting a selection (Slice 8, Task 37). What's selected is one stretch of each text block it touches. The browser
 * says which stretches, the server reads them from the saved document, and what comes back is each stretch's new words.
 * They go in as a suggestion, only the words that change, so formatting stays on the rest. What isn't text in a line (a
 * chip, a merge field, a footnote, a line break) is kept: it stands in the text as one character of its own, in its
 * order, and a rewrite that loses one isn't used. It's asked for by one of the ways below or in the person's own words
 * (Task 39), and what comes back can be changed again before it goes in.
 */

export const REWRITE_STYLES = ["protective", "plainer", "shorter", "formal", "tighten", "expand"] as const;
export type RewriteStyle = (typeof REWRITE_STYLES)[number];

/** The most text one rewrite takes, in characters, and the most paragraphs. */
export const REWRITE_MAX = 8_000;
export const REWRITE_BLOCKS_MAX = 20;

/** A stretch of one text block: the block's place among them, and where in its line (as text-index.ts has lines). */
export interface RewriteTarget {
  index: number;
  start: number;
  end: number;
  /** The line's characters there, as the browser has them: the server's must be the same. */
  text: string;
}

/** One kept thing: its character in the text, and what it reads as ("Bellhaven Marine", "a footnote"). */
export interface Kept {
  mark: string;
  reads: string;
}

/** A stretch to rewrite, read from the document. */
export interface RewritePiece {
  index: number;
  start: number;
  end: number;
  /** Its text, each kept thing one character (`Kept.mark`). */
  text: string;
  kept: Kept[];
}

/** A stretch with its new words, both with their kept characters. */
export interface RewrittenPiece {
  index: number;
  start: number;
  end: number;
  before: string;
  after: string;
  kept: Kept[];
}

export type DocRewrite =
  | {
      status: "rewritten";
      pieces: RewrittenPiece[];
      /**
       * Numbers and quoted words the new text has and the old didn't, and the other way round. Asked for in their own
       * words, those that aren't in what they said or in what it's from either, and those nothing took the place of.
       */
      added: string[];
      dropped: string[];
      /** Asked for in their own words: the passages and the records its facts came from, and what it left blank. */
      from?: PassageLink[];
      records?: RecordLink[];
      needed?: string[];
    }
  /** It already reads as asked. */
  | { status: "unchanged" }
  /** It couldn't do it, in its own words ("The passage doesn't say which party is the client."). `write`: it's new text that was asked for. */
  | { status: "declined"; why: string; write?: true }
  /** What came back lost a merge field, a chip or a footnote, or wasn't for these paragraphs. */
  | { status: "unusable" }
  | { status: "refused" };

const KEPT_FIRST = 0xe000;
/** Kept characters come from here on: a stretch of Unicode nobody writes with. */
const KEPT_MAX = 0x400;
export const KEPT = /[\uE000-\uE3FF]/g;
export const keptMark = (n: number): string => String.fromCharCode(KEPT_FIRST + n);

const sizeOf = (node: DocJSON): number =>
  typeof node.text === "string" ? node.text.length : node.type === FOOTNOTE || node.content ? 2 + (node.content ?? []).reduce((n, c) => n + sizeOf(c), 0) : 1;

const marked = (node: DocJSON, ...types: string[]): boolean => Boolean(node.marks?.some((m) => types.includes(m.type)));
/** Suggested in or out, or in another format: a suggestion on it would take that one's place. */
const suggested = (node: DocJSON): boolean => marked(node, "insertion", "deletion", "modification");

const readsAs = (node: DocJSON): string => (node.type === FOOTNOTE ? "a footnote" : node.type === "hardBreak" ? "a line break" : inlineText(node) || "an image");

/** Every text block, in order, and whether it (or what it's in) is suggested in or out whole. */
function textBlocks(content: DocJSON): { block: DocJSON; change: DocPassageRun["change"] }[] {
  const out: { block: DocJSON; change: DocPassageRun["change"] }[] = [];
  const walk = (node: DocJSON, outer: DocPassageRun["change"]) => {
    const change = changeOf(node, outer);
    if (TEXT_BLOCK_TYPES.has(node.type ?? "")) out.push({ block: node, change });
    else for (const child of node.content ?? []) walk(child, change);
  };
  walk(content, undefined);
  return out;
}

/** What isn't text, as many characters as it takes: a block's line as the browser has it (text-index.ts). */
const standsFor = (node: DocJSON, size: number): string => (node.type === "hardBreak" ? "\n" : STAND_IN.repeat(size));

export const hasWords = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);

/**
 * Why a selection can't be rewritten: its words aren't these any more, part of it has a suggestion on it already, part
 * is code, which no suggestion can be made on, or it's too long.
 */
export type RewriteBar = "changed" | "suggested" | "code" | "too_long";

/** The stretches as the document has them, ready to rewrite, or why they can't be. */
export function rewritePieces(content: DocJSON, targets: readonly RewriteTarget[]): { pieces: RewritePiece[] } | { bar: RewriteBar } {
  if (targets.length > REWRITE_BLOCKS_MAX || targets.reduce((n, t) => n + t.text.length, 0) > REWRITE_MAX) return { bar: "too_long" };
  const blocks = textBlocks(content);
  const pieces: RewritePiece[] = [];
  let n = 0;
  let last = -1;
  for (const target of targets) {
    const found = blocks[target.index];
    if (!found || target.index <= last || target.start >= target.end) return { bar: "changed" };
    if (found.change) return { bar: "suggested" };
    const { block } = found;
    if (block.type === "codeBlock") return { bar: "code" };
    last = target.index;
    let at = 0;
    let line = "";
    let text = "";
    const kept: Kept[] = [];
    for (const child of block.content ?? []) {
      const size = sizeOf(child);
      const from = Math.max(at, target.start);
      const to = Math.min(at + size, target.end);
      if (from < to) {
        if (suggested(child)) return { bar: "suggested" };
        if (marked(child, "code")) return { bar: "code" };
        if (typeof child.text === "string") {
          const words = child.text.slice(from - at, to - at);
          // Its own characters would be read as something kept.
          if (words.search(KEPT) >= 0) return { bar: "changed" };
          line += words;
          text += words;
        } else {
          line += standsFor(child, to - from);
          if (n === KEPT_MAX) return { bar: "too_long" };
          const mark = keptMark(n++);
          kept.push({ mark, reads: readsAs(child) });
          text += mark;
        }
      }
      at += size;
    }
    if (line !== target.text) return { bar: "changed" };
    // Nothing but chips or spaces: there are no words to rewrite.
    if (!hasWords(text)) continue;
    pieces.push({ index: target.index, start: target.start, end: target.end, text, kept });
  }
  return pieces.length ? { pieces } : { bar: "changed" };
}

/** These stretches, up to `max` characters in all: a question about a long selection is about its first part. */
export function firstPart(targets: readonly RewriteTarget[], max: number): RewriteTarget[] {
  const out: RewriteTarget[] = [];
  let left = max;
  for (const t of targets) {
    if (left <= 0) break;
    const text = t.text.slice(0, left);
    out.push({ ...t, end: t.start + text.length, text });
    left -= text.length;
  }
  return out;
}

/**
 * What's selected, read from the document: each stretch's words, and which are only suggested in or out. One that moved
 * since (a paragraph went in above it) is found where it is now, nearest first; null when its words are gone.
 */
export function selectedRuns(content: DocJSON, targets: readonly RewriteTarget[]): DocPassageRun[][] | null {
  const blocks = textBlocks(content);
  const lines = blocks.map(({ block }) => (block.content ?? []).map((c) => c.text ?? standsFor(c, sizeOf(c))).join(""));
  const out: DocPassageRun[][] = [];
  for (const target of targets) {
    if (!target.text) return null;
    let [index, start] = [target.index, target.start];
    if (lines[index]?.slice(start, target.end) !== target.text) {
      const near = lines.flatMap((line, i) => (line.includes(target.text) ? [i] : [])).sort((a, b) => Math.abs(a - target.index) - Math.abs(b - target.index))[0];
      if (near === undefined) return null;
      [index, start] = [near, lines[near]!.indexOf(target.text)];
    }
    const end = start + target.text.length;
    const { block, change: outer } = blocks[index]!;
    const runs: DocPassageRun[] = [];
    let at = 0;
    for (const child of block.content ?? []) {
      const size = sizeOf(child);
      const [from, to] = [Math.max(at, start), Math.min(at + size, end)];
      // A footnote's words are in the document's own passage.
      const text = from >= to || child.type === FOOTNOTE ? "" : typeof child.text === "string" ? child.text.slice(from - at, to - at) : inlineText(child);
      at += size;
      if (!text) continue;
      const change = changeOf(child, outer);
      const last = runs.at(-1);
      if (last && last.change === change) last.text += text;
      else runs.push(change ? { text, change } : { text });
    }
    if (runs.length) out.push(runs);
  }
  return out.length ? out : null;
}

/** Whether `after` still has everything `before` keeps, once each and in the same order. */
export const keepsAll = (before: string, after: string): boolean => (before.match(KEPT) ?? []).join("") === (after.match(KEPT) ?? []).join("");

/** Below this share of words in common, a stretch reads better replaced whole than word by word. */
const WORDS_SHARED = 0.35;
const words = (s: string) => s.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;

/**
 * What changes from `before` to `after`, word by word, in reading order. What's kept is always "same": the words
 * between two kept things are matched on their own.
 */
export function rewriteParts(before: string, after: string): DiffPart[] {
  const out: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    if (!text) return;
    const last = out.at(-1);
    if (last?.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  const marks = before.match(KEPT) ?? [];
  const old = before.split(KEPT);
  const now = after.split(KEPT);
  old.forEach((was, i) => {
    const is = now[i] ?? "";
    const parts = diffTexts(was, is);
    const shared = parts.reduce((n, p) => n + (p.kind === "same" ? words(p.text) : 0), 0);
    if (was && is && was !== is && shared < WORDS_SHARED * Math.max(words(was), words(is))) {
      push("removed", was);
      push("added", is);
    } else for (const p of parts) push(p.kind, p.text);
    push("same", marks[i] ?? "");
  });
  return out;
}

/** `text` with each run of spaces as one, and where each of its characters starts in `text`. */
function spaced(text: string): { flat: string; at: number[] } {
  const at: number[] = [];
  let flat = "";
  for (const { 0: run, index } of text.matchAll(/\s+|\S/g)) {
    at.push(index);
    flat += /\s/.test(run) ? " " : run;
  }
  return { flat, at: [...at, text.length] };
}

/**
 * New words with the old ones' own spaces where the words stay: a tab, two spaces after a full stop or a no-break space
 * isn't something a rewrite changes. Both have what's kept as its characters.
 */
export function withSpacesOf(before: string, after: string): string {
  const [old, now] = [spaced(before), spaced(after)];
  let [i, k] = [0, 0];
  let out = "";
  for (const { kind, text } of rewriteParts(old.flat, now.flat)) {
    if (kind === "same") out += before.slice(old.at[i], old.at[i + text.length]);
    if (kind === "added") out += after.slice(now.at[k], now.at[k + text.length]);
    if (kind !== "added") i += text.length;
    if (kind !== "removed") k += text.length;
  }
  return out;
}
