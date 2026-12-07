/*
 * Search on the clients index. The database keeps a folded `search_text` for each client (name,
 * email, domain and the phone's digits) and a space-separated list of its matter numbers; a
 * search is one case- and accent-blind substring match against either.
 */

/**
 * Lower-case without Latin accents: "José ÁLVAREZ" → "jose alvarez". The database's private.fold
 * maps the same Latin letters, so a folded search matches folded search_text. Latin letters that
 * aren't a base letter plus marks (ø, æ, ß) only change case, and so does every other script: its
 * marks are part of the letter (й, ガ, प्रि), and Korean stays in syllables, as in the database.
 */
export function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC")
    .toLowerCase();
}

/** Typed like a phone number: digits with the usual punctuation, and enough digits to mean one. */
const PHONE_LIKE = /^[\d\s()+.-]+$/;
const MIN_PHONE_DIGITS = 3;

/** A double-quoted PostgREST value, so commas, dots, colons and parentheses stay part of it. */
const quoted = (value: string) => `"${value.replace(/[\\"]/g, (c) => `\\${c}`)}"`;

/** One condition of a search: a case-blind LIKE pattern (backslash escapes) on one column. */
export interface SearchPattern {
  column: "search_text" | "matter_numbers";
  pattern: string;
}

/**
 * What a search matches, any one being enough, or null when there's nothing to search for. A phone-like search
 * also matches the digits alone, so "555-0142" and "(212) 555-0142" find a client whose phone is stored as
 * "(212) 555-0142". People have a search_text too, and no matter numbers: search them with `matterNumbers: false`.
 */
export function searchPatterns(q: string, { matterNumbers = true }: { matterNumbers?: boolean } = {}): SearchPattern[] | null {
  const term = fold(q).replace(/\s+/g, " ").trim();
  if (!term.replace(/[\s*]/g, "")) return null;

  const like = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const out: SearchPattern[] = [{ column: "search_text", pattern: like(term) }];
  if (matterNumbers) out.push({ column: "matter_numbers", pattern: like(term) });
  // A US number pasted with its country code ("+1 212 555 0142") still matches "(212) 555-0142".
  const all = term.replace(/\D/g, "");
  const digits = all.length === 11 && all.startsWith("1") ? all.slice(1) : all;
  if (PHONE_LIKE.test(term) && digits.length >= MIN_PHONE_DIGITS && digits !== term) {
    out.push({ column: "search_text", pattern: like(digits) });
  }
  return out;
}

/**
 * The same search as the body of a PostgREST `or` filter (supabase-js `.or()` wraps it in `or=(…)`), or null when
 * there's nothing to search for.
 */
export function searchFilter(q: string, opts: { matterNumbers?: boolean } = {}): string | null {
  const patterns = searchPatterns(q, opts);
  if (!patterns) return null;
  return patterns.map((p) => `${p.column}.ilike.${quoted(`*${p.pattern.slice(1, -1)}*`)}`).join(",");
}
