import { z } from "zod";

/**
 * Next-prompt suggestions: two to four short follow-ups offered under the latest answer, each written as the
 * member would type it, sent as their next message when picked. Browser-safe: the shape and the guards every
 * suggestion passes, wherever it came from. Names of the engine behind an answer are the server's to drop.
 */

/** The most suggestions shown under one answer. */
export const MAX_SUGGESTIONS = 4;
/** The longest suggestion, in characters. */
export const SUGGESTION_MAX_CHARS = 70;

/** A list of suggestions as the stream and a stored message carry it. */
export const Suggestions = z.array(z.string().min(1).max(SUGGESTION_MAX_CHARS)).max(MAX_SUGGESTIONS);
export type Suggestions = z.infer<typeof Suggestions>;

/** Offered after a refusal: what Spector can help with is always answerable. */
export const OUT_OF_SCOPE_SUGGESTIONS: readonly string[] = ["What can Spector help me with?"];

/** Filler that names no next step: never offered. Matched against the whole suggestion. */
const FILLER =
  /^(?:(?:can|could) you )?(?:please )?(?:tell me more|elaborate|explain (?:that|this|it|more|further)|more (?:details|info(?:rmation)?)|go on|continue|keep going|anything else|what else|thanks?(?: you)?|ok(?:ay)?|got it|sounds good|great|yes|no)(?: please)?[.?!]*$/i;

/**
 * Never offered: asking whether authority is "good law" (Spector shows treatment, it doesn't vouch), praise,
 * markdown, dashes the answer style bans, emoji, links and tags.
 */
const BANNED: readonly RegExp[] = [
  /\bgood law\b/i,
  /\bstill (?:valid|good)\b/i,
  /\bgreat question\b/i,
  /[–—]/,
  /[*_`#<>[\]{}|\\]/,
  /https?:\/\//i,
  /(?![©®™])\p{Extended_Pictographic}/u,
];

/** Lower case, punctuation and runs of space dropped: two suggestions that read the same are one. */
const sameKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

/** A list marker, a number, or quotation marks around the whole suggestion: not part of what the member types. */
function tidy(raw: string): string {
  let s = raw.replace(/\s+/g, " ").trim();
  s = s.replace(/^(?:[-•‣◦▪●+]|\d{1,2}[.)])\s+/, "");
  const quoted = /^["“'‘](.*)["”'’]$/.exec(s);
  if (quoted) s = quoted[1]!.trim();
  return s;
}

/**
 * The suggestions worth offering, in order: tidied (spaces, list markers and wrapping quotation marks dropped),
 * then kept only when they are text, at most SUGGESTION_MAX_CHARS long, not filler, free of anything BANNED,
 * not the member's own message again (`avoid`), and not a repeat of one already kept. At most MAX_SUGGESTIONS.
 */
export function cleanSuggestions(raw: readonly unknown[], opts: { avoid?: readonly string[] } = {}): string[] {
  const seen = new Set((opts.avoid ?? []).map(sameKey));
  const kept: string[] = [];
  for (const r of raw) {
    if (typeof r !== "string") continue;
    const s = tidy(r);
    const key = sameKey(s);
    if (!key || s.length > SUGGESTION_MAX_CHARS || FILLER.test(s) || BANNED.some((re) => re.test(s)) || seen.has(key)) continue;
    seen.add(key);
    kept.push(s);
    if (kept.length === MAX_SUGGESTIONS) break;
  }
  return kept;
}
