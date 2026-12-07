import { UNVERIFIED_QUOTE_MARK, type QuotedPassage, type RunMode } from "@spector/core";
import { buildSystemLayers, type SystemLayer } from "../prompt";
import { BRAIN_PROFILES, profileForMode } from "../profiles";
import type { TextRequest } from "../providers/types";
import type { ConversationContext } from "./contracts";
import { MIN_QUOTE_WORDS } from "./grounding";
import { GENERAL_PLAYBOOK, generalPreferencesLayer, generalUserTurn } from "./prompt";

/** Output budget per general answer. Thinking counts against it, so it is far larger than the answer needs. */
export const GENERAL_MAX_TOKENS = 16_000;

/** The general answer's system prompt: the shared layers (jurisdiction included), then the member's preferences. */
export function generalSystemLayers(ctx: ConversationContext, mode: RunMode): SystemLayer[] {
  return [
    ...buildSystemLayers({ rolePlaybook: GENERAL_PLAYBOOK, spectorModel: profileForMode(mode), mode: "work", jurisdiction: ctx.jurisdiction }),
    generalPreferencesLayer(ctx.preferences),
  ];
}

/**
 * The free-text request for a general answer, with the mode's composer. The caller adds the stream callbacks.
 * No document goes with it, whatever the context holds.
 */
export function generalRequest(question: string, ctx: ConversationContext, mode: RunMode): TextRequest {
  const own: ConversationContext = { ...ctx, documents: [] };
  return {
    binding: BRAIN_PROFILES[profileForMode(mode)].composer,
    system: generalSystemLayers(own, mode),
    user: generalUserTurn(question, own),
    maxTokens: GENERAL_MAX_TOKENS,
    context: { purpose: "chat_general" },
  };
}

/** Quotation marks and white space as one form: curly quotes as straight ones, runs of white space as one space. */
const plain = (s: string) =>
  s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();

/** Inline quotations: straight and curly, double and single (an apostrophe inside a word is not one), across lines. */
const INLINE: readonly RegExp[] = [
  /"([^"]+)"/g,
  /“([^”]+)”/g,
  /(?<![\p{L}\p{N}])‘(?=\S)([\s\S]*?\S)’(?![\p{L}\p{N}])/gu,
  /(?<![\p{L}\p{N}'])'(?=[^\s'])([\s\S]*?[^\s'])'(?![\p{L}\p{N}])/gu,
];
const BLOCK_LINE = /^[ \t]{0,3}>/;
const BLOCK_PREFIX = /^(?:[ \t]{0,3}>[ \t]?)+/;
const PARAGRAPH_BREAK = /\n[ \t]*\n/;
const ELLIPSIS = /\s*(?:\.\.\.|…)\s*/;
const ENCLOSING_MARKS = /^["'“”‘’]+|["'“”‘’]+$/g;

/** A quotation in the text: where it is, its words, and whether it is a blockquote. The mark goes at `end`. */
interface Spot {
  start: number;
  end: number;
  quote: string;
  block: boolean;
}

/** Each markdown blockquote (a run of `>` lines) as one quotation, its mark at the end of its last line. */
function blockquotes(text: string): Spot[] {
  const spots: Spot[] = [];
  let run: { start: number; end: number; lines: string[] } | null = null;
  const close = () => {
    const quote = plain(run!.lines.join(" ")).replace(ENCLOSING_MARKS, "").trim();
    if (quote) spots.push({ start: run!.start, end: run!.end, quote, block: true });
    run = null;
  };
  let offset = 0;
  for (const line of text.split("\n")) {
    if (BLOCK_LINE.test(line)) {
      run ??= { start: offset, end: offset, lines: [] };
      run.end = offset + line.length;
      run.lines.push(line.replace(BLOCK_PREFIX, ""));
    } else if (run) close();
    offset += line.length + 1;
  }
  if (run) close();
  return spots;
}

/** Inline quotations outside the blockquotes, none spanning a paragraph break; of two that overlap, the outer one. */
function inlineQuotes(text: string, blocks: readonly Spot[]): Spot[] {
  const found: Spot[] = [];
  for (const pattern of INLINE) {
    for (const m of text.matchAll(pattern)) {
      const start = m.index;
      const end = start + m[0].length;
      if (PARAGRAPH_BREAK.test(m[1]!)) continue;
      if (blocks.some((b) => start < b.end && end > b.start)) continue;
      found.push({ start, end, quote: plain(m[1]!), block: false });
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: Spot[] = [];
  for (const s of found) if (!kept.some((k) => s.start < k.end && s.end > k.start)) kept.push(s);
  return kept;
}

/** The quotation's pieces (split at an ellipsis), without the punctuation a writer may add at either end. */
const pieces = (quote: string) =>
  quote
    .split(ELLIPSIS)
    .map((p) => p.replace(/^[\s.,;:!?]+|[\s.,;:!?]+$/g, ""))
    .filter(Boolean);

/** Whether one source holds every piece, in order. */
const holds = (source: string, parts: readonly string[]) => {
  let at = 0;
  for (const part of parts) {
    const i = source.indexOf(part, at);
    if (i === -1) return false;
    at = i + part.length;
  }
  return true;
};

/**
 * What a general answer may quote: the member's own words. Their message, their earlier messages and their
 * notes; never a document (a general answer is sent none) and never Spector's own past answers.
 */
export function quoteSources(question: string, ctx: ConversationContext): string[] {
  return [question, ...ctx.memories, ...ctx.history.turns.filter((t) => t.role === "user").map((t) => t.text)];
}

/**
 * Holds a general answer's quotations to `sources` (`quoteSources`), in code, as `enforceGrounding` does for
 * documents. A quotation is a passage in quotation marks of any style (straight or curly, double or single,
 * across lines) of MIN_QUOTE_WORDS words or more, or any markdown blockquote, whatever its length. Each is
 * looked for in each source (white space, curly quotes, an ellipsis and punctuation at its ends allowed for).
 * One no source holds is marked in the text with UNVERIFIED_QUOTE_MARK (after its closing mark, or at the end
 * of the blockquote) and listed as not found; nothing is removed. Shorter inline quotations (a term, a word
 * being corrected) are terms, not quotations.
 */
export function holdQuotes(text: string, sources: readonly string[]): { text: string; quotes: QuotedPassage[] } {
  const haystacks = sources.map(plain);
  const blocks = blockquotes(text);
  const spots = [...blocks, ...inlineQuotes(text, blocks)].sort((a, b) => a.start - b.start);
  const quotes: QuotedPassage[] = [];
  const marks: number[] = [];
  for (const spot of spots) {
    const parts = pieces(spot.quote);
    const words = parts.join(" ").split(" ").filter(Boolean).length;
    if (words === 0 || (!spot.block && words < MIN_QUOTE_WORDS)) continue;
    const found = haystacks.some((h) => holds(h, parts));
    quotes.push({ text: spot.quote, found });
    if (!found) marks.push(spot.end);
  }
  let out = text;
  for (const at of marks.sort((a, b) => b - a)) out = `${out.slice(0, at)} ${UNVERIFIED_QUOTE_MARK}${out.slice(at)}`;
  return { text: out, quotes };
}
