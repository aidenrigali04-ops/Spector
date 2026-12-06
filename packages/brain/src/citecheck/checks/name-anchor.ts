import { isAbbreviation } from "../context";
import { caseNamesMatch, comparable, partyCovered, splitParties, words, type Word } from "./names";

/**
 * The metadata check's case-name decision (ruling R43). It does not depend on isolating the brief's exact name:
 * given the source's name, it looks at the text just before the citation and asks whether the words there
 * name the source's two parties.
 *
 * - `before` is the text since the previous citation ended; it is cut back to the sentence start here, and the
 *   last "v." in it is found. The plaintiff candidates are the SUFFIXES of the words before it, longest first
 *   (so "Petitioner in Roe" is read as "Roe" because the suffix "Roe" matches). The defendant candidates are
 *   the words after it, whole or cut at a clause break (a comma, or a lowercase word no name holds).
 * - A candidate matches a source party under `partyCovered` (token subset after normalisation, abbreviations,
 *   whole-party acronyms) and must contain the party's anchor word, so a common word alone ("Industries") is
 *   not "Other Industries".
 * - The name passes when a plaintiff suffix matches one source party and a defendant candidate matches the
 *   other, in either order. No list of lead-in words is consulted.
 * - With no "v." in the text (In re, Ex parte, a bare cite, a single-party name) the extractor's name is
 *   compared under the same rules.
 *
 * Returns true (the name is the source's), false (it is not) or null (nothing comparable: no name, or only
 * generic words such as "Co.").
 */
export function anchoredNameMatch(
  before: string,
  extractorName: string | undefined,
  sourceName: string,
): boolean | null {
  const read = parseBefore(before);
  if (!read) {
    const named = extractorName ? caseNamesMatch(extractorName, sourceName) : null;
    // The extractor cuts a name short ("Professional Ethics Opinion 705" for "In re Advisory Committee on
    // Professional Ethics Opinion 705"). When the source is one party, a suffix of the words just before the
    // citation that is the whole party, anchor included, is the name written out.
    return named === true || writtenOut(before, sourceName) ? true : named;
  }

  const sourceParties = splitParties(sourceName).map(words);
  // A source with no "v." is one party; one pool stands in for both sides.
  const sources = sourceParties.length >= 2 ? sourceParties : [words(sourceName)];

  const plaintiffs = read.plaintiffs.map(words).filter((w) => w.length > 0);
  const defendants = read.defendants.map(words).filter((w) => w.length > 0);
  const plaintiffComparable = plaintiffs.some(comparable);
  const defendantComparable = defendants.some(comparable);
  if (!plaintiffComparable && !defendantComparable) return null;

  const anyParty = (candidates: Word[][]) =>
    candidates.some((c) => comparable(c) && sources.some((s) => partyCovered(c, s)));
  if (!plaintiffComparable) return anyParty(defendants);
  if (!defendantComparable) return anyParty(plaintiffs);

  for (const p of plaintiffs) {
    if (!comparable(p)) continue;
    for (let i = 0; i < sources.length; i++) {
      if (!partyCovered(p, sources[i]!)) continue;
      for (const d of defendants) {
        if (!comparable(d)) continue;
        for (let j = 0; j < sources.length; j++) {
          if (i === j && sources.length > 1) continue;
          if (partyCovered(d, sources[j]!)) return true;
        }
      }
    }
  }
  return false;
}

/** True when a suffix of the last sentence before the citation matches the source's single party (anchor included). */
function writtenOut(before: string, sourceName: string): boolean {
  if (splitParties(sourceName).length !== 1) return false;
  const source = words(sourceName);
  const toks = sinceSentenceStart(before.replace(/[\s,]+$/, "")).split(/\s+/).filter(Boolean).slice(-MAX_WORDS);
  for (let n = toks.length; n >= 1; n--) {
    const suffix = words(toks.slice(toks.length - n).join(" "));
    if (suffix.length > 0 && comparable(suffix) && partyCovered(suffix, source)) return true;
  }
  return false;
}

const MAX_WORDS = 25;
const VERSUS = /\s(?:v|vs)\.?\s+/gi;
const CLOSERS = /["”’')\]]+$/;
/** Lowercase words that sit inside the second party's name; any other lowercase word is a clause break. */
const INSIDE_NAME = new Set([
  "of", "the", "and", "for", "ex", "rel", "re", "on", "in", "de", "la", "le", "del", "du", "van", "von",
  "der", "den", "a", "an", "et", "al", "parte", "against", "to", "at", "by", "as", "with", "from",
]);

interface Read {
  /** Suffixes of the words before "v.", longest first. */
  plaintiffs: string[];
  /** The words after "v.", whole and cut at each clause break, longest first. */
  defendants: string[];
}

/** The text after the last sentence end that is not an abbreviation's period. */
function sinceSentenceStart(text: string): string {
  const toks = [...text.matchAll(/\S+/g)];
  for (let i = toks.length - 1; i >= 0; i--) {
    const t = toks[i]![0];
    const bare = t.replace(CLOSERS, "");
    if (/[?!;:]$/.test(bare) || (/\.$/.test(bare) && !isAbbreviation(t) && !/^(?:rel|al)\.$/i.test(bare))) {
      return text.slice(toks[i]!.index! + t.length);
    }
  }
  return text;
}

function parseBefore(before: string): Read | null {
  const head = sinceSentenceStart(before.replace(/[\s,]+$/, "")).trim();
  let split: RegExpExecArray | null = null;
  for (const m of head.matchAll(VERSUS)) split = m as RegExpExecArray;
  if (!split) return null;
  const left = head.slice(0, split.index);
  const right = head.slice(split.index + split[0].length);
  // "In re X" and "Ex parte X" have no second party: a "v." name earlier in the sentence is another case's.
  if (/(?:^|\s)(?:In re|Ex parte|In the Matter of|Matter of)\s/i.test(right)) return null;

  const l = left.split(/\s+/).filter(Boolean).slice(-MAX_WORDS);
  const plaintiffs: string[] = [];
  for (let n = l.length; n >= 1; n--) plaintiffs.push(l.slice(l.length - n).join(" "));

  const r = right.split(/\s+/).filter(Boolean).slice(0, MAX_WORDS);
  const ends = new Set<number>([r.length]);
  for (let i = 0; i < r.length; i++) {
    const next = r[i + 1];
    const comma = /,$/.test(r[i]!);
    const lowerBreak =
      next !== undefined &&
      /^[a-z]/.test(next.replace(/^[("“‘'[]+/, "")) &&
      !INSIDE_NAME.has(next.replace(/[^a-z]/g, ""));
    const paren = next !== undefined && /^[(\[]/.test(next);
    if (comma || lowerBreak || paren) ends.add(i + 1);
  }
  const defendants = [...ends]
    .sort((a, b) => b - a)
    .map((n) => r.slice(0, n).join(" "))
    .filter((d) => d.trim() !== "");
  return plaintiffs.length > 0 && defendants.length > 0 ? { plaintiffs, defendants } : null;
}
