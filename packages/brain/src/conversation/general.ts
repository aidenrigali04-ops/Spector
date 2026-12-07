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

/** The free-text request for a general answer, with the mode's composer. The caller adds the stream callbacks. */
export function generalRequest(question: string, ctx: ConversationContext, mode: RunMode): TextRequest {
  return {
    binding: BRAIN_PROFILES[profileForMode(mode)].composer,
    system: generalSystemLayers(ctx, mode),
    user: generalUserTurn(question, ctx),
    maxTokens: GENERAL_MAX_TOKENS,
    context: { purpose: "chat_general" },
  };
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const QUOTED = /"([^"\n]+)"|“([^”\n]+)”/g;

/**
 * Holds a general answer's quotations to the turn's documents, in code, as `enforceGrounding` does: every
 * double-quoted passage of MIN_QUOTE_WORDS words or more is looked for in each document (whitespace ignored).
 * One no document holds is marked in the text with UNVERIFIED_QUOTE_MARK, right after its closing mark, and
 * listed as not found; nothing is removed. Shorter quoted words (a term, a word being corrected) are not
 * quotations of a document. With no document attached there is nothing to quote, and the text is unchanged.
 */
export function holdQuotes(text: string, ctx: ConversationContext): { text: string; quotes: QuotedPassage[] } {
  if (ctx.documents.length === 0) return { text, quotes: [] };
  const documents = ctx.documents.map((d) => squash(d.text));
  const quotes: QuotedPassage[] = [];
  const marks: number[] = [];
  for (const m of text.matchAll(QUOTED)) {
    const quote = squash(m[1] ?? m[2] ?? "");
    if (quote.split(" ").length < MIN_QUOTE_WORDS) continue;
    const found = documents.some((d) => d.includes(quote));
    quotes.push({ text: quote, found });
    if (!found) marks.push(m.index + m[0].length);
  }
  let out = text;
  for (const at of marks.reverse()) out = `${out.slice(0, at)} ${UNVERIFIED_QUOTE_MARK}${out.slice(at)}`;
  return { text: out, quotes };
}
