import { caseNamesMatch, comparable, partyCovered, splitParties, words, wordsAgree, type Word } from "./names";

/**
 * The metadata check's case-name decision (ruling R47, replacing R43's sentence cuts). One pure function of
 * the text before the citation, the extractor's name and the source's name. Returns true (the name is the
 * source's), false (it is not) or null (nothing comparable).
 *
 * (a) The last " v. " or " vs. " in the text since the previous citation ended is found. The plaintiff
 *     candidates are the SUFFIXES of the words before it, longest first, up to 14 words. The plaintiff side
 *     is never cut at a period or a sentence end: a suffix either matches a source party or it does not, and
 *     that is what leaves earlier sentence text out ("The rule is clear. Roe" is read as "Roe").
 *     One exception, for safety: a suffix does not start inside an abbreviated name, that is right after
 *     "&", or after an abbreviation and a connector ("Univ. of Cal." is not "Cal."; "Because of Roe" is "Roe").
 *     A connector after a period means the period ended an abbreviation, not a sentence.
 * (b) The defendant side is ALL the words between that "v." and the citation. A source party must match a
 *     PREFIX of them (`partyCovered`, anchor included), and the REMAINDER must hold no capitalised word:
 *     lowercase words, punctuation and a parenthetical that names no one are allowed. A capitalised word
 *     after the matched name, or after the name's own words end, means the "v." name is another citation's
 *     ("Smith v. Jones, as the court held in Brown, 410 U.S. 113" is a citation of Brown), and the
 *     extractor's own name decides, as in (f).
 * (d) A plaintiff (or defendant) that is only generic words ("Co.") never passes on the other party alone: the
 *     extractor's name fails it if it is comparable and not the source's, and otherwise it is not comparable.
 * (e) A name the extractor cut short is rescued by the words before the citation only when the extractor's
 *     name is itself a strict suffix of the written-out party, so a name it read whole is never overridden.
 * (f) With no usable "v." (In re, Ex parte, a bare cite, a single-party name, or (b) rejecting it) the
 *     extractor's name is compared under `caseNamesMatch`, anchor included.
 *
 * `caseNameBefore` and `LEAD_IN_WORDS` (context.ts) are display-only; no word list is consulted here.
 */
export function anchoredNameMatch(
  before: string,
  extractorName: string | undefined,
  sourceName: string,
): boolean | null {
  const read = readVersus(before);
  if (read) {
    const verdict = decideVersus(read, extractorName, sourceName);
    if (verdict !== ANOTHER_CITATION) return verdict;
  }
  return byExtractor(before, extractorName, sourceName);
}

const MAX_PLAINTIFF_WORDS = 14;
/** No party name is longer; past this the words after "v." are only checked for a capitalised word. */
const MAX_DEFENDANT_WORDS = 25;
const VERSUS = /\s(?:v|vs)\.?\s+/gi;
const SINGLE_PARTY = /(?:^|\s)(?:In re|Ex parte|In the Matter of|Matter of)\s/i;
/** Lowercase words that sit inside a party's name; any other lowercase word ends it. */
const INSIDE_NAME = new Set([
  "of", "the", "and", "&", "for", "ex", "rel", "re", "on", "in", "de", "la", "le", "del", "du", "van", "von",
  "der", "den", "a", "an", "et", "al", "parte", "against", "to", "at", "by", "as", "with", "from",
]);
/** Connectors that tie a word to the abbreviation before it ("Univ. of Cal.", "Pac. Gas & Elec."). */
const BINDING = new Set(["of", "and", "&", "for"]);

const ANOTHER_CITATION = Symbol("another citation");

interface Versus {
  /** The words before "v.", at most MAX_PLAINTIFF_WORDS. */
  left: string[];
  /** Every word between "v." and the citation. */
  right: string[];
}

const bare = (tok: string) => tok.replace(/^[("“‘'[]+/, "").replace(/["”’')\],;:]+$/, "");
const lowerWord = (tok: string) => bare(tok).toLowerCase().replace(/\.$/, "");
const isConnector = (tok: string) => /^[a-z&]/.test(bare(tok)) && INSIDE_NAME.has(lowerWord(tok));
/** A word that names someone: it starts with a capital letter. */
const isCapitalised = (tok: string) => /^[A-Z]/.test(bare(tok));
/** "Univ.", "Dep't", "U.S.": capitalised and written as an abbreviation. */
const isAbbreviated = (tok: string) => /^[A-Z][A-Za-z.]*\.$/.test(bare(tok)) || /^[A-Z][a-z]*['’][a-z]{1,3}$/.test(bare(tok));
/** The words of a party name end at a lowercase word no name holds, an opening bracket, or ; : ? ! */
const endsName = (tok: string) => /^[([]/.test(tok) || (/^[a-z]/.test(bare(tok)) && !isConnector(tok));
const endsAfter = (tok: string) => /[;:?!]["”’')\]]*$/.test(tok);

function readVersus(before: string): Versus | null {
  // "W. Va." is one word of a name.
  const head = before.replace(/\bW\.\s+Va\./g, "W.Va.").replace(/[\s,]+$/, "");
  let split: RegExpExecArray | null = null;
  for (const m of head.matchAll(VERSUS)) split = m as RegExpExecArray;
  if (!split) return null;
  const right = head.slice(split.index + split[0].length);
  // "In re X" and "Ex parte X" have no second party: a "v." name before them is another case's.
  if (SINGLE_PARTY.test(` ${right}`)) return null;
  const toks = (s: string) => s.split(/\s+/).filter(Boolean);
  const r = toks(right);
  if (r.length === 0) return null;
  return { left: toks(head.slice(0, split.index)).slice(-MAX_PLAINTIFF_WORDS), right: r };
}

/** Where the name after "v." ends: the index of the first word that is not part of it. */
function nameEnd(right: readonly string[]): number {
  for (let i = 0; i < right.length; i++) {
    if (endsName(right[i]!)) return i;
    if (endsAfter(right[i]!)) return i + 1;
  }
  return right.length;
}

/** True when a plaintiff suffix starting at `s` would start inside an abbreviated name (see (a)). */
function insideAbbreviatedName(left: readonly string[], s: number): boolean {
  let t = s;
  while (t < left.length && BINDING.has(lowerWord(left[t]!)) && !isCapitalised(left[t]!)) t += 1;
  if (t >= left.length) return true;
  let j = t - 1;
  let skipped = false;
  while (j >= 0 && BINDING.has(lowerWord(left[j]!)) && !isCapitalised(left[j]!)) {
    if (bare(left[j]!) === "&") return true;
    skipped = true;
    j -= 1;
  }
  return skipped && j >= 0 && isAbbreviated(left[j]!);
}

/** The words just before "v." that read as a name (capitalised words and connectors), for rule (d). */
function trailingName(left: readonly string[]): string[] {
  let s = left.length;
  while (s > 0 && (isCapitalised(left[s - 1]!) || isConnector(left[s - 1]!))) s -= 1;
  return left.slice(s);
}

function decideVersus(read: Versus, extractorName: string | undefined, sourceName: string): boolean | null | typeof ANOTHER_CITATION {
  const sourceParties = splitParties(sourceName).map(words);
  // A source with no "v." is one party; one pool stands in for both sides.
  const sources = sourceParties.length >= 2 ? sourceParties : [words(sourceName)];

  const plaintiffs: Word[][] = [];
  for (let s = 0; s < read.left.length; s++) {
    if (insideAbbreviatedName(read.left, s)) continue;
    const p = words(read.left.slice(s).join(" "));
    if (p.length > 0 && comparable(p)) plaintiffs.push(p);
  }
  const defendants: Array<{ party: Word[]; clean: boolean }> = [];
  for (let k = Math.min(read.right.length, MAX_DEFENDANT_WORDS); k >= 1; k--) {
    const d = words(read.right.slice(0, k).join(" "));
    if (d.length === 0 || !comparable(d)) continue;
    defendants.push({ party: d, clean: !read.right.slice(k).some(isCapitalised) });
  }

  let matchedButFollowed = false;
  for (let i = 0; i < sources.length; i++) {
    if (!plaintiffs.some((p) => partyCovered(p, sources[i]!))) continue;
    for (let j = 0; j < sources.length; j++) {
      if (i === j && sources.length > 1) continue;
      for (const d of defendants) {
        if (!partyCovered(d.party, sources[j]!)) continue;
        if (d.clean) return true;
        matchedButFollowed = true;
      }
    }
  }
  // The name matched but a capitalised word follows it, or a capitalised word follows the name's own end:
  // the "v." name is not this citation's.
  const end = nameEnd(read.right);
  if (matchedButFollowed || read.right.slice(end).some(isCapitalised)) return ANOTHER_CITATION;

  // The "v." name is this citation's and is not the source's, unless a side of it names no one (d).
  const plaintiff = words(trailingName(read.left).join(" "));
  const defendant = words(read.right.slice(0, end).join(" "));
  if (!comparable(plaintiff) || !comparable(defendant)) {
    const named = extractorName ? caseNamesMatch(extractorName, sourceName) : null;
    return named === false ? false : null;
  }
  return false;
}

function byExtractor(before: string, extractorName: string | undefined, sourceName: string): boolean | null {
  if (!extractorName) return null;
  const named = caseNamesMatch(extractorName, sourceName);
  if (named === true || cutShort(before, extractorName, sourceName)) return true;
  return named;
}

/**
 * Rule (e): the extractor cut a one-party name short ("Professional Ethics Opinion 705" for "In re Advisory
 * Committee on Professional Ethics Opinion 705"). True when a suffix of the words before the citation is the
 * source's party (anchor included) and the extractor's name is a strict suffix of that suffix.
 */
function cutShort(before: string, extractorName: string, sourceName: string): boolean {
  if (splitParties(sourceName).length !== 1 || splitParties(extractorName).length !== 1) return false;
  const source = words(sourceName);
  const cut = words(extractorName);
  if (cut.length === 0) return false;
  const toks = before.replace(/[\s,]+$/, "").split(/\s+/).filter(Boolean).slice(-MAX_PLAINTIFF_WORDS);
  for (let n = toks.length; n >= 1; n--) {
    const written = words(toks.slice(toks.length - n).join(" "));
    if (written.length <= cut.length || !comparable(written) || !partyCovered(written, source)) continue;
    const tail = written.slice(written.length - cut.length);
    if (tail.every((w, i) => wordsAgree(w, cut[i]!))) return true;
  }
  return false;
}
