import { UNVERIFIED_QUOTE_MARK, type QuotedPassage, type RunMode } from "@spector/core";
import { buildSystemLayers, type SystemLayer } from "../prompt";
import { BRAIN_PROFILES, profileForMode } from "../profiles";
import type { ModelBinding } from "../profiles";
import type { TextRequest } from "../providers/types";
import type { ConversationContext } from "./contracts";
import { MIN_QUOTE_WORDS } from "./grounding";
import { GENERAL_PLAYBOOK, generalPreferencesLayer, generalUserTurn, todayIn, WRITING_PLAYBOOK, writingUserTurn, type Fix } from "./prompt";
import { writingOf } from "./writing";

/**
 * A free-text answer's system prompt: the shared layers (jurisdiction included), then the member's preferences.
 * `rolePlaybook`: WRITING_PLAYBOOK for a text written from documents.
 */
export function generalSystemLayers(ctx: ConversationContext, mode: RunMode, rolePlaybook: string = GENERAL_PLAYBOOK): SystemLayer[] {
  return [
    ...buildSystemLayers({ rolePlaybook, evidence: "chat", spectorModel: profileForMode(mode), mode: "work", jurisdiction: ctx.jurisdiction }),
    generalPreferencesLayer(ctx.preferences),
  ];
}

/**
 * The composer for a chat turn. A member is waiting on the answer and the request has a fixed time limit, so the
 * two highest effort levels come down to "high": above it the model thinks for much longer, for a gain nobody has
 * measured on these answers, and an answer that runs out of time or budget is worth nothing. The citation check's
 * own roles keep their profile's effort.
 */
export function chatComposer(binding: ModelBinding): ModelBinding {
  return binding.effort === "xhigh" || binding.effort === "max" ? { ...binding, effort: "high" } : binding;
}

/**
 * The free-text request for a general answer, with the mode's composer. The caller adds the stream callbacks.
 * A text the member asked for that has documents to be written from (`writingOf`) gets them, and its own playbook. No
 * document goes with any other, whatever the context holds. With `partial` (the answer so far, stopped at the output
 * budget), the request continues it from where it stops.
 */
export function generalRequest(question: string, ctx: ConversationContext, mode: RunMode, partial?: string, fix?: Fix): TextRequest {
  const profile = BRAIN_PROFILES[profileForMode(mode)];
  const today = todayIn(ctx.timezone);
  const writing = writingOf(question, ctx);
  const own: ConversationContext = { ...ctx, documents: [] };
  return {
    binding: chatComposer(profile.composer),
    ...(writing && writing.from.length > 0
      ? { system: generalSystemLayers(ctx, mode, WRITING_PLAYBOOK), user: writingUserTurn(question, ctx, today, writing.drafts, partial) }
      : { system: generalSystemLayers(own, mode), user: generalUserTurn(question, own, today, partial, fix) }),
    maxTokens: profile.composerMaxTokens,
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

const BLOCK_LINE = /^[ \t]{0,3}>/;
const BLOCK_PREFIX = /^(?:[ \t]{0,3}>[ \t]?)+/;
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

const WORD = /[\p{L}\p{N}]/u;
const LETTER = /\p{L}/u;
const isWord = (c: string | undefined) => c !== undefined && WORD.test(c);
/** Where a straight single quotation may open: the start, white space, or opening punctuation. */
const OPENS_AFTER = /[\s([{"“—–-]/;
/** Where one may close: the end, white space, or punctuation. */
const CLOSES_BEFORE = /[\s.,;:!?)\]}"”—–-]/;

/**
 * Inline quotations, found in one pass (linear in the text, whatever is left unclosed): straight and curly
 * double quotes; curly single quotes opening after a non-word and closing before one (so "tenant’s" is no
 * close); straight single quotes opening after white space or punctuation right before a letter (so "'90s"
 * is no opener) and closing after a non-space right before white space, punctuation or the end. Quotations
 * may span lines but never a paragraph break, which drops whatever is open. Ones inside a blockquote are the
 * blockquote's; of two that overlap, the outer one is kept.
 */
function inlineQuotes(text: string, blocks: readonly Spot[]): Spot[] {
  const found: Spot[] = [];
  const open: Record<"double" | "curlyDouble" | "curlySingle" | "single", number | null> = {
    double: null,
    curlyDouble: null,
    curlySingle: null,
    single: null,
  };
  const close = (kind: keyof typeof open, end: number) => {
    const start = open[kind]!;
    open[kind] = null;
    const inner = text.slice(start + 1, end);
    if (inner.trim()) found.push({ start, end: end + 1, quote: plain(inner), block: false });
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const before = text[i - 1];
    const after = text[i + 1];
    if (c === "\n") {
      let k = i + 1;
      while (text[k] === " " || text[k] === "\t") k++;
      if (text[k] === "\n") open.double = open.curlyDouble = open.curlySingle = open.single = null;
    } else if (c === '"') {
      if (open.double === null) open.double = i;
      else close("double", i);
    } else if (c === "“") open.curlyDouble = i;
    else if (c === "”") {
      if (open.curlyDouble !== null) close("curlyDouble", i);
    } else if (c === "‘") {
      if (!isWord(before)) open.curlySingle = i;
    } else if (c === "’") {
      if (open.curlySingle !== null && !isWord(after) && before !== undefined && !/\s/.test(before)) close("curlySingle", i);
    } else if (c === "'") {
      const opens = (before === undefined || OPENS_AFTER.test(before)) && after !== undefined && LETTER.test(after);
      const closes = before !== undefined && !/\s/.test(before) && (after === undefined || CLOSES_BEFORE.test(after));
      if (open.single !== null && closes) close("single", i);
      else if (opens) open.single = i;
    }
  }
  const outside = found.filter((s) => !blocks.some((b) => s.start < b.end && s.end > b.start));
  outside.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: Spot[] = [];
  let reach = -1;
  for (const s of outside) {
    if (s.start < reach) continue;
    kept.push(s);
    reach = s.end;
  }
  return kept;
}

/** The quotation's pieces (split at an ellipsis), without the punctuation a writer may add at either end. */
const pieces = (quote: string) =>
  quote
    .split(ELLIPSIS)
    .map((p) => p.replace(/^[\s.,;:!?]+|[\s.,;:!?]+$/g, ""))
    .filter(Boolean);

/**
 * Whether one source holds every piece, in order. Capitals aren't compared: the member's "review the rent schedule",
 * quoted back as "Review the rent schedule", is still their words (seen live, 2026-12-31, marked as not checked).
 */
const holds = (held: string, quoted: readonly string[]) => {
  const source = held.toLowerCase();
  let at = 0;
  for (const piece of quoted) {
    const part = piece.toLowerCase();
    const i = source.indexOf(part, at);
    if (i === -1) return false;
    at = i + part.length;
  }
  return true;
};

/**
 * What a general answer may quote: the member's own words. Their message, their earlier messages and their
 * notes; never a document (a general answer is sent none) and never Spector's own past answers. A Research answer may
 * also quote what its case search read (`ctx.found`).
 *
 * A text written from documents (`writingOf`) may quote those too, by their words where this turn holds them, and
 * their names. One that changes an earlier text may keep the quotations that were found when it was written, so they
 * still count once the document is gone or its text isn't held (a reload).
 */
export function quoteSources(question: string, ctx: ConversationContext): string[] {
  const own = [
    question,
    ...ctx.memories,
    ...ctx.history.turns.filter((t) => t.role === "user").map((t) => t.text),
    // A Research answer may quote what its case search read: the searches, and each found case's name, excerpt and passages.
    ...(ctx.found ? [...ctx.found.queries, ...ctx.found.cases.flatMap((c) => [c.name, c.snippet, ...(c.quote ? [c.quote] : []), ...(c.passages ?? [])])] : []),
    ...(ctx.statutes ?? []).flatMap((s) => [s.heading, s.text]),
  ];
  const writing = writingOf(question, ctx);
  if (!writing) return own;
  return [...own, ...ctx.documents.flatMap((d) => [d.name, ...(d.text === null ? [] : [d.text])]), ...writing.drafts.flatMap((t) => foundQuotes(t.text))];
}

/** A text's quotations, in the order they stand. */
function quotationsIn(text: string): Spot[] {
  const blocks = blockquotes(text);
  return [...blocks, ...inlineQuotes(text, blocks)].sort((a, b) => a.start - b.start);
}

/** The quotations of a text Spector wrote that it carries no mark after: each was found when the text was written. */
const foundQuotes = (text: string): string[] =>
  quotationsIn(text)
    .filter((s) => !s.quote.endsWith(UNVERIFIED_QUOTE_MARK) && !text.startsWith(UNVERIFIED_QUOTE_MARK, s.end + 1))
    .map((s) => s.quote);

const MARK = UNVERIFIED_QUOTE_MARK.replace(/[[\]]/g, "\\$&");
/** The mark after a quotation, or at the end of a blockquote's line. */
const MARKED_QUOTE = new RegExp(String.raw`(["”'’]|^[ \t]{0,3}>[^\n]*?)[ \t]*${MARK}`, "gm");

/**
 * Holds a general answer's quotations to `sources` (`quoteSources`), in code, as `enforceGrounding` does for
 * documents. A quotation is a passage in quotation marks of any style (straight or curly, double or single,
 * across lines) of MIN_QUOTE_WORDS words or more, or any markdown blockquote, whatever its length. Each is
 * looked for in each source (white space, curly quotes, an ellipsis and punctuation at its ends allowed for).
 * One no source holds is marked in the text with UNVERIFIED_QUOTE_MARK (after its closing mark, or at the end
 * of the blockquote) and listed as not found; nothing is removed. Shorter inline quotations (a term, a word
 * being corrected) are terms, not quotations. The mark is this code's to write: one already there, copied from an
 * earlier text, is taken out first, so no quotation carries two or a stale one.
 */
export function holdQuotes(written: string, sources: readonly string[]): { text: string; quotes: QuotedPassage[] } {
  const text = written.replace(MARKED_QUOTE, "$1");
  const haystacks = sources.map(plain);
  const spots = quotationsIn(text);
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
