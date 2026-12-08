/*
 * Find, as Google Docs' Find and replace: where a query is in a document's text, as plain text or a
 * regular expression, with or without Match case. Case-blind finding folds case, never accents: é is
 * not e, as in Google Docs. Each line of the text is searched on its own, so a match never runs from
 * one paragraph into the next, and ^ and $ are where a line starts and ends. A match of nothing (^,
 * \b, x*) is stepped over, never looped on. A search stops at MAX_MATCHES, and one that takes longer
 * than FIND_BUDGET_MS returns what it found by then: the clock is read after each match and each line.
 * Replacing, with its $1, is the editor's (components/docs/find-replace.ts).
 */

export interface FindOptions {
  matchCase: boolean;
  /** Use regular expressions. */
  regex: boolean;
}

/** Where a match is in the text: from its first character to just past its last. */
export interface TextRange {
  from: number;
  to: number;
}

export type FindResult = TextRange[] | { error: "invalid" };

/** At most this many matches; the rest aren't looked for. */
export const MAX_MATCHES = 10_000;
/** How long a search may take, in milliseconds. */
export const FIND_BUDGET_MS = 50;

/** What a regular expression would read as syntax, escaped for plain text (the Unicode flag allows no other escapes). */
const SYNTAX = /[\\^$.*+?()[\]{}|/]/g;

/**
 * The query as a regular expression: global and Unicode-aware, case-blind unless Match case. Null for
 * an empty query, and invalid for an expression that can't be read.
 */
export function findPattern(
  query: string,
  options: FindOptions,
): RegExp | null | { error: "invalid" } {
  if (!query) return null;
  const source = options.regex ? query : query.replace(SYNTAX, "\\$&");
  try {
    return new RegExp(source, options.matchCase ? "gu" : "giu");
  } catch {
    return { error: "invalid" };
  }
}

/** Past a match of nothing at `at`: the next character, both halves of an emoji at once. */
function stepOver(line: string, at: number): number {
  const code = line.codePointAt(at);
  return at + (code !== undefined && code > 0xffff ? 2 : 1);
}

/**
 * Where the query is in the text, in order and not overlapping, as offsets into the text. `now`, in
 * milliseconds, is there for tests.
 */
export function findMatches(
  text: string,
  query: string,
  options: FindOptions,
  now: () => number = () => performance.now(),
): FindResult {
  const pattern = findPattern(query, options);
  if (pattern === null) return [];
  if (!(pattern instanceof RegExp)) return pattern;

  const started = now();
  const over = () => now() - started > FIND_BUDGET_MS;
  const found: TextRange[] = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    pattern.lastIndex = 0;
    for (let m = pattern.exec(line); m; m = pattern.exec(line)) {
      const end = m.index + m[0].length;
      if (end > m.index) {
        found.push({ from: offset + m.index, to: offset + end });
        if (found.length >= MAX_MATCHES) return found;
      } else {
        pattern.lastIndex = stepOver(line, m.index);
      }
      if (over()) return found;
    }
    if (over()) return found;
    offset += line.length + 1;
  }
  return found;
}
