/*
 * Find, as Google Docs' Find and replace: where a query is in a document's text, as plain text or a
 * regular expression, with or without Match case. Case-blind finding folds case, never accents: é is
 * not e, as in Google Docs. Each line of the text is searched on its own, so a match never runs from
 * one paragraph into the next, and ^ and $ are where a line starts and ends. An object in the text
 * (U+FFFC, the stand-in for a chip) ends a line too: no match takes one in, so no Replace removes one.
 * A match of nothing (^, \b, x*) is stepped over, never looped on. A search stops at MAX_MATCHES, and
 * one that takes longer than FIND_BUDGET_MS returns what it found by then: the clock is read after
 * each match and each line. One the expression engine gives up on (a RangeError from a runaway
 * expression) returns what it found too. Each says it was cut short. Replacing, with its $1, is the
 * editor's (components/docs/find-replace.ts).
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

/** A search's matches, and whether it stopped before the end of the text. */
export interface FindOutcome {
  matches: TextRange[];
  /** Cut short: by MAX_MATCHES, by FIND_BUDGET_MS, or by the expression engine giving up. */
  cut: boolean;
}

/** At most this many matches; the rest aren't looked for. */
export const MAX_MATCHES = 10_000;
/** How long a search may take, in milliseconds. */
export const FIND_BUDGET_MS = 50;
/**
 * How long Replace all's search may take. It's asked for once, so it gets far longer than find's
 * live search, but not forever: a slow expression on a long document stops and says so.
 */
export const REPLACE_ALL_BUDGET_MS = 2_000;

/**
 * The one character a document's text holds for an object in it (a chip): the text index writes it,
 * and find treats it as a line's end, so no match takes one in.
 */
export const STAND_IN = "\uFFFC";

/** What a regular expression would read as syntax, escaped for plain text (the Unicode flag allows no other escapes). */
const SYNTAX = /[\\^$.*+?()[\]{}|/]/g;
/** Where find's lines end: a line break, and an object in the text (a chip's stand-in). */
const LINE_ENDS = new RegExp(`[\\n${STAND_IN}]`);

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

/** The line of the text that [from, to) is in, as find reads lines: where it starts and ends. */
export function lineAround(text: string, from: number, to: number): { start: number; end: number } {
  // The engine's own searches, kept to the paragraph: the line breaks first, then a stand-in only
  // between them. A loop per character was slow on long paragraphs; an unbounded search for a
  // stand-in read the whole document per match, since most documents have none.
  const breakBefore = from > 0 ? text.lastIndexOf("\n", from - 1) + 1 : 0;
  const breakAfter = text.indexOf("\n", to);
  const paragraphEnd = breakAfter < 0 ? text.length : breakAfter;
  const objectBefore = text.slice(breakBefore, from).lastIndexOf(STAND_IN);
  const objectAfter = text.slice(to, paragraphEnd).indexOf(STAND_IN);
  return {
    start: objectBefore < 0 ? breakBefore : breakBefore + objectBefore + 1,
    end: objectAfter < 0 ? paragraphEnd : to + objectAfter,
  };
}

/**
 * Where the query is in the text, in order and not overlapping, as offsets into the text, and whether
 * the search was cut short. `now`, in milliseconds, is there for tests; `budgetMs` is how long it may
 * run (find's live search: FIND_BUDGET_MS; Replace all: REPLACE_ALL_BUDGET_MS).
 */
export function searchText(
  text: string,
  query: string,
  options: FindOptions,
  now: () => number = () => performance.now(),
  budgetMs: number = FIND_BUDGET_MS,
): FindOutcome | { error: "invalid" } {
  const pattern = findPattern(query, options);
  if (pattern === null) return { matches: [], cut: false };
  if (!(pattern instanceof RegExp)) return pattern;

  const started = now();
  const over = () => now() - started > budgetMs;
  const matches: TextRange[] = [];
  const cut: FindOutcome = { matches, cut: true };
  const lines = text.split(LINE_ENDS);
  let offset = 0;
  try {
    for (let i = 0; i < lines.length; i++) {
      if (i > 0 && over()) return cut;
      const line = lines[i]!;
      pattern.lastIndex = 0;
      for (let m = pattern.exec(line); m; m = pattern.exec(line)) {
        const end = m.index + m[0].length;
        if (end > m.index) {
          if (matches.length >= MAX_MATCHES) return cut;
          matches.push({ from: offset + m.index, to: offset + end });
        } else {
          pattern.lastIndex = stepOver(line, m.index);
        }
        if (over()) return cut;
      }
      offset += line.length + 1;
    }
  } catch {
    // The engine gave up on the expression (its backtracking stack overflowed, say): what's found stands.
    return cut;
  }
  return { matches, cut: false };
}

/** The matches alone: searchText without whether it was cut short. */
export function findMatches(
  text: string,
  query: string,
  options: FindOptions,
  now?: () => number,
): FindResult {
  const found = searchText(text, query, options, now);
  return "error" in found ? found : found.matches;
}
