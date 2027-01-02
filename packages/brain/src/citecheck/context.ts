/**
 * Citation context: which claim is a citation cited for, and what does it quote?
 *
 * Heuristic (deterministic, no model):
 *  1. Look at the text before the citation (`fullSpan.start`), at most WINDOW characters back.
 *  2. Split it into sentences. A sentence ends at `.`, `?` or `!` (plus any closing quotes or
 *     brackets) followed by whitespace and then something that can start a sentence (a capital,
 *     digit, quote or opening bracket), unless the period belongs to a protected abbreviation
 *     (`U.S.`, `F.`, `So.`, `v.`, `Co.`, `Inc.`, `Cir.`, `Ct.`, `App.`, `Supp.`, `No.`, `Id.` and
 *     similar) or is a single-letter initial. A blank line also ends a sentence.
 *  3. The proposition is the last, unfinished sentence: the text from the start of the citation's own
 *     sentence up to the citation. Citation signals (`See`, `See also`, `Cf.`, `Accord`, `E.g.,` ...)
 *     are removed from its start, and from its end when they follow a comma, semicolon or bracket.
 *  4. If that is empty (the citation is a sentence of its own, as in `Claim. Brown, 347 U.S. at 495.`),
 *     the proposition is the previous sentence, skipping sentences that are themselves only a
 *     citation (`Id. at 4.`, `Brown, 347 U.S. at 495.`) so an Id. cite inherits the claim above it.
 *     A period inside an open quotation (straight or curly) never ends a sentence, so a quoted passage
 *     of several sentences stays whole. A quotation counts only if it closes within MAX_QUOTE_LENGTH
 *     characters and before a blank line; a stray, unbalanced quote mark is ignored.
 *  5. The quoted text is the last `"..."` or curly-quoted span inside the proposition. Quotes outside
 *     the proposition are never read.
 *
 * Known limits: a string cite (`A; B`) gives its later citations the earlier ones as trailing text unless
 * the caller blanks them out first (`findCitations` does, with spaces of equal length; the semicolons
 * left behind are trimmed here), and a citation in the middle of a sentence (`In Brown,
 * 347 U.S. 483, the Court held ...`) gets only the words before it. Both fail toward a weaker
 * proposition, never a fabricated one.
 */

import { ABBREVIATIONS } from "./checks/names";
import type { Span } from "./types";

/** How far back from a citation the proposition search reads. */
export const CONTEXT_WINDOW = 4000;
const WINDOW = CONTEXT_WINDOW;
const MAX_QUOTE_LENGTH = 1500;
const MAX_SKIPPED_CITATION_SENTENCES = 3;

const PROTECTED_ABBREVIATIONS = new Set(
  [
    "U.S.",
    "U.S.C.",
    "F.",
    "So.",
    "v.",
    "Co.",
    "Inc.",
    "Corp.",
    "Ltd.",
    "Cir.",
    "Ct.",
    "Cl.",
    "App.",
    "Supp.",
    "No.",
    "Nos.",
    "Id.",
    "Bd.",
    "Educ.",
    "Dist.",
    "Dep't.",
    "Ass'n.",
    "Mr.",
    "Mrs.",
    "Ms.",
    "Dr.",
    "St.",
    "Cal.",
    "Ill.",
    "Mass.",
    "Pa.",
    "Tex.",
    "e.g.",
    "i.e.",
    "cf.",
    "S.",
    "P.",
    "A.",
    "N.E.",
    "N.W.",
    "S.E.",
    "S.W.",
    "L.",
    "Ed.",
    "Rev.",
    "Stat.",
    "Op.",
    "Att'y.",
    "Gen.",
  ].map((s) => s.toLowerCase()),
);

// Longest first so `see also` wins over `see`.
const SIGNALS = [
  "but see, e.g.,",
  "see, e.g.,",
  "but see",
  "but cf.",
  "see also",
  "see generally",
  "see",
  "cf.",
  "accord",
  "e.g.,",
  "contra",
  "compare",
];

const SIGNAL_SOURCE = SIGNALS.map((s) => s.replace(/[.]/g, "\\.").replace(/\s+/g, "\\s+")).join("|");
const LEADING_SIGNAL = new RegExp(`^(?:${SIGNAL_SOURCE})(?=[\\s,]|$)[\\s,]*`, "i");
const TRAILING_SIGNAL = new RegExp(`(?:^|[,;(]\\s*)(?:${SIGNAL_SOURCE})[\\s,]*$`, "i");

/** `Id.`, `Ibid.`, or a case name followed by a volume and reporter: a sentence that is only a cite. */
const CITATION_SENTENCE = /^(?:Id\.|Ibid\.|[A-Z][\w.'&\- ]{0,80},\s*\d{1,4}\s+[A-Z])/;

function tokenBefore(text: string, periodIndex: number): string {
  let i = periodIndex;
  while (i > 0 && !/\s/.test(text[i - 1] ?? "")) i--;
  return text.slice(i, periodIndex + 1);
}

function isProtected(token: string): boolean {
  // Strip opening punctuation, e.g. `(U.S.`.
  const t = token.replace(/^[("'“\[]+/, "");
  if (PROTECTED_ABBREVIATIONS.has(t.toLowerCase())) return true;
  // A single capital initial (`J.`, `F.`) or a dotted run of initials (`U.S.`, `D.C.`).
  if (/^(?:[A-Z]\.)+$/.test(t)) return true;
  // A numbered ordinal-style abbreviation such as `2d.` is not a sentence end either.
  return /^\d+[a-z]{1,2}\.$/.test(t);
}

/**
 * Finds balanced quotations as [open, close] index pairs. A straight `"` opens when it follows
 * whitespace, an opening bracket, a colon or a dash (or starts the text) and closes otherwise. When
 * a second opener appears before a close, the latest one wins, so a stray earlier mark is dropped.
 * An opener with no closer within MAX_QUOTE_LENGTH characters, or one that reaches a blank line, is
 * unbalanced and ignored.
 */
function quoteRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let open = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    let isOpen: boolean;
    if (ch === "“") isOpen = true;
    else if (ch === "”") isOpen = false;
    else if (ch === '"') {
      const prev = text[i - 1];
      const next = text[i + 1];
      isOpen = (prev === undefined || /[\s(\[:—–-]/.test(prev)) && next !== undefined && !/\s/.test(next);
    } else if (ch === "\n" && open >= 0 && /^\n[ \t]*\n/.test(text.slice(i))) {
      open = -1; // a paragraph break ends any open quotation: it was unbalanced
      continue;
    } else continue;

    if (isOpen) {
      open = i;
    } else if (open >= 0) {
      if (i - open <= MAX_QUOTE_LENGTH) ranges.push([open, i]);
      open = -1;
    }
  }
  return ranges;
}

/** Splits text into sentences. The last element is the unfinished tail (possibly empty). */
function splitSentences(text: string): string[] {
  const out: string[] = [];
  const quotes = quoteRanges(text);
  let from = 0;
  const boundary = /([.?!]+)(["”’')\]]*)(\s+)|(\n[ \t]*\n\s*)/g;
  let m: RegExpExecArray | null;
  while ((m = boundary.exec(text)) !== null) {
    const isBlankLine = m[4] !== undefined;
    const end = m.index + m[0].length;
    if (!isBlankLine) {
      // A boundary inside a quotation does not count, unless the quote closes within this match's
      // own closing marks (`unequal." Brown` ends the sentence, `here. Second` does not).
      const closersEnd = m.index + (m[1]?.length ?? 0) + (m[2]?.length ?? 0);
      if (quotes.some(([open, close]) => open < m!.index && close >= closersEnd)) continue;
      const next = text[end];
      const startsSentence = next === undefined || /[A-Z0-9"“'(\[]/.test(next);
      if (!startsSentence) continue;
      const lastPunct = m.index + (m[1]?.length ?? 1) - 1;
      // `?` and `!` are always ends; a lone `.` may belong to an abbreviation.
      if (m[1] === "." && isProtected(tokenBefore(text, lastPunct))) continue;
    }
    out.push(text.slice(from, end));
    from = end;
  }
  out.push(text.slice(from));
  return out;
}

function stripSignals(sentence: string): string {
  let s = sentence.replace(/\s+/g, " ").trim();
  for (let i = 0; i < 4; i++) {
    const next = s.replace(LEADING_SIGNAL, "").trim();
    if (next === s) break;
    s = next;
  }
  for (let i = 0; i < 4; i++) {
    const next = s.replace(TRAILING_SIGNAL, "").trim();
    if (next === s) break;
    s = next;
  }
  // A bare `(` or dash left where a signal was removed, and the semicolons (with any commas) a masked
  // neighbouring citation (`A; B`) leaves behind.
  return s
    .replace(/[\s(–—-]+$/, "")
    .replace(/^[\s;,]+/, "")
    .replace(/\s*;[\s;,]*$/, "")
    .trim();
}

function lastQuote(proposition: string): string | null {
  const re = /“([^”]+)”|"([^"]+)"/g;
  let last: string | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(proposition)) !== null) {
    const body = (m[1] ?? m[2] ?? "").trim();
    if (body) last = body;
  }
  return last;
}

export function citationContext(
  doc: string,
  fullSpan: Span,
  /** Set to whether the claim was taken from a sentence that another citation stands in or after. */
  told?: { pastCitation?: boolean },
): { proposition: string | null; quotedText: string | null } {
  const end = Math.max(0, Math.min(fullSpan.start, doc.length));
  const before = doc.slice(Math.max(0, end - WINDOW), end);
  const sentences = splitSentences(before);

  let proposition = stripSignals(sentences[sentences.length - 1] ?? "");
  let pastCitation = false;
  if (!proposition) {
    // The citation is a sentence of its own: use the nearest earlier sentence that is a claim.
    let skipped = 0;
    for (let i = sentences.length - 2; i >= 0; i--) {
      const candidate = stripSignals(sentences[i] ?? "");
      if (!candidate) continue;
      if (CITATION_SENTENCE.test(candidate) && skipped < MAX_SKIPPED_CITATION_SENTENCES) {
        skipped++;
        continue;
      }
      proposition = candidate;
      // Another citation stands in or after that sentence (blanked out by the caller, or skipped above):
      // the sentence's quotation is from that citation's source, not this one's.
      pastCitation = skipped > 0 || / {6,}/.test(sentences.slice(i).join(""));
      break;
    }
  }
  if (told) told.pastCitation = pastCitation;
  if (!proposition) return { proposition: null, quotedText: null };
  return { proposition, quotedText: pastCitation ? null : lastQuote(proposition) };
}

/** A parenthetical that says where words came from or how the court sat, not what the case holds. */
const NOT_AN_EXPLANATION =
  /^(?:quoting|citing|quoted in|cited in|internal|emphasis|alterations?|citations?|footnotes?|brackets|cleaned up|en banc|per curiam|plurality|majority|mem\.|table|unpublished|same|collecting cases|[\w.'’ -]{1,40},\s*(?:C\.)?J\.,)/i;

/**
 * A citation's own explanation of what its case holds: `See also Roe v. Wade, 410 U.S. 113 (1973) (recognizing a
 * constitutional right to abortion)`. It is the claim for a citation that otherwise borrows the claim of the
 * citation before it (`A complaint must state ... Twombly. See also Roe (...)`): that sentence was written for
 * the other case, and Roe was marked as not supporting it (production, 2027-01-02).
 */
export function explainedClaim(parenthetical: string | undefined, minWords: number): { proposition: string; quotedText: string | null } | null {
  const body = parenthetical?.replace(/\s+/g, " ").trim() ?? "";
  if (!body || NOT_AN_EXPLANATION.test(body) || body.split(" ").length < minWords) return null;
  return { proposition: body, quotedText: lastQuote(body) };
}

/** What follows a citation's comma without being its claim: history, a second authority, an aside. */
const NOT_A_CLAIM =
  /^(?:but|see|cf\.?|accord|contra|compare|which|who|though|although|however|and|or|as|e\.g\.|aff'd|rev'd|cert\.|overruled|abrogated|superseded|vacated|quoting|citing|at\s+\d|\d)/i;

/**
 * A sentence that names its case first states the claim after the citation: `In Brown v. Board of Education,
 * 347 U.S. 483, 495 (1954), the Court held that "..."`. `citationContext` reads only what comes before, and gets
 * `In`, so the claim and its quotation went unchecked. `before` is what it found; `after` is the text that follows
 * the citation, cut before the next one. Used only where the text before gives no claim of its own, or ends by
 * leading into the citation (`As the Court explained in`).
 */
export function claimAfterLeadIn(before: string | null, after: string, minWords: number): { proposition: string; quotedText: string | null } | null {
  const words = before?.split(/\s+/).filter(Boolean).length ?? 0;
  if (before && words >= minWords && !/\b(?:in|under)$/i.test(before)) return null;
  const opener = /^,[ \t]+/.exec(after);
  if (!opener) return null;
  const first = (splitSentences(after.slice(opener[0].length))[0] ?? "").trim();
  if (NOT_A_CLAIM.test(first) || first.split(/\s+/).length < minWords) return null;
  return { proposition: first, quotedText: lastQuote(first) };
}

/**
 * A list written citation first (`(1) Celotex Corp. v. Catrett, 477 U.S. 317 (1986): a moving party may point to an
 * absence of evidence. (2) ...`) states each claim after its citation, where `citationContext` never looks, so the
 * citation would be tested against the item before it. `after` is the text that follows the citation, cut before
 * the next citation: when it opens with a colon or a dash, the claim is the sentence that follows.
 */
export function claimAfterCitation(after: string): { proposition: string; quotedText: string | null } | null {
  // On the citation's own line only: a dash that opens the next line is the next item's bullet.
  const opener = /^[)\]]?[ \t]*(?::|[–—]|[ \t]-(?=[ \t]))[ \t]*/.exec(after);
  if (!opener || opener[0].trim() === "") return null;
  const first = splitSentences(after.slice(opener[0].length))[0] ?? "";
  // An aside is not the claim: "— but see Anderson", "– which Defendant ignores". Nor are a word or two.
  if (/^(?:but|see|cf\.?|accord|contra|compare|which|who|though|although|however|and|or|as|e\.g\.)\b/i.test(first.trim())) return null;
  if (first.trim().split(/\s+/).length < 4) return null;
  // A cut before the next item can leave its number behind: `... case. (2) `.
  const proposition = first.replace(/\s*(?:\(\d{1,3}\)|\d{1,3}[.)])\s*$/, "").trim();
  if (!proposition) return null;
  return { proposition, quotedText: lastQuote(proposition) };
}

// ---------------------------------------------------------------------------------------------
// Case names

/**
 * Words that start a sentence or a citation signal rather than a case name, so a name never reaches back
 * over them ("See Smith v. Jones", "Thus Smith v. Jones"). Lowercase, without punctuation.
 */
const NOT_NAME = new Set([
  "see", "cf", "accord", "compare", "contra", "but", "also", "and", "or", "in", "on", "at", "as", "if",
  "under", "per", "by", "with", "from", "that", "this", "thus", "hence", "here", "there", "then", "when",
  "while", "where", "because", "although", "since", "even", "indeed", "e.g", "i.e", "citing", "quoting",
  "following", "holding", "applying", "to", "is", "are", "was", "were", "held",
]);

/** Sentence-opening adverbs and the like that take a comma: "Moreover, Smith v. Jones". */
const LEAD_INS = new Set([
  "moreover", "however", "furthermore", "thus", "hence", "indeed", "here", "there", "therefore",
  "finally", "also", "instead", "rather", "again", "likewise", "nevertheless", "nonetheless", "notably",
  "importantly", "specifically", "first", "second", "third", "next", "then", "yet", "still", "otherwise",
  "conversely", "meanwhile", "further", "additionally", "overall", "similarly", "accordingly", "so",
  "but", "and", "or", "for", "see", "cf", "accord", "contra", "compare",
]);

/** Lowercase words that sit inside a case name. */
const NAME_CONNECTORS = new Set([
  "of", "the", "and", "for", "ex", "rel", "rel.", "re", "on", "in", "de", "la", "le", "del", "du",
  "van", "von", "der", "den", "a", "an", "et", "al", "al.", "parte", "&", "against", "to",
]);

/** Lowercase connectors a name does not start with ("held that the Smith v. Jones"). */
const LEADING_FILLER = new Set(["the", "of", "and", "for", "a", "an", "on", "in", "to", "at", "et", "against"]);

/**
 * First words of a sentence-opening phrase that ends in "on" or "to" ("Relying on", "According to"). Such a
 * phrase is an opener only when it begins with one of these or holds a role noun (see `ROLE_NOUNS`).
 */
const OPENER_FIRST_WORDS = new Set([
  "according", "relying", "contrary", "pursuant", "due", "subject", "based", "turning", "looking",
  "focusing", "deferring", "applying", "following", "citing", "quoting", "reversed", "affirmed",
]);

/** Institution and role nouns: a capitalised run holding one and ending in "in"/"on"/... is an opener ("The Court of Appeals in"). */
const ROLE_NOUNS = new Set([
  "court", "courts", "circuit", "justice", "judge", "panel", "appeals", "district", "tribunal", "majority",
  "dissent", "plaintiff", "plaintiffs", "defendant", "defendants", "government", "state", "legislature",
  "congress",
]);

/** The lowercase prepositions that end an opener ("The Court in", "Reversed in", "Relying on", "According to"). */
const OPENER_PREPOSITIONS = new Set(["in", "on", "to", "under", "by", "from"]);

/**
 * LEAD-IN WORDS (ruling R41a). A word that opens a sentence or a citation and is not part of a case name:
 * a Bluebook signal, an adverb or conjunction that starts a sentence, or a preposition that ends a lead-in
 * ("Because of", "Relying on"). Written lowercase, letters only ("e.g." is "eg"). One list, in one place.
 *
 * Besides these, a capitalised word at the start of a sentence that ends in "-ing" ("Following", "Rejecting",
 * "Overruling") is a lead-in word too; see `isLeadInRun`. The ordinals "First", "Second" and "Third" are left
 * out on purpose: "First National Bank" is a name.
 *
 * Why dropping them is safe: removing a lead-in word can only shorten the brief's name toward the text
 * immediately before the citation, and `metadataCheck` still compares both parties with the source, so a
 * wrong case does not become a right one. The most a drop can do is compare fewer words of a real name that
 * begins with one ("Under Armour", "Reading Co.").
 */
export const LEAD_IN_WORDS: ReadonlySet<string> = new Set([
  // Bluebook signals
  "see", "also", "generally", "eg", "cf", "compare", "with", "accord", "contra", "but",
  // Function words and sentence-opening adverbs
  "under", "per", "thus", "here", "since", "because", "given", "like", "unlike", "contrast", "of", "and",
  "yet", "so", "still", "then", "indeed", "moreover", "however", "therefore", "accordingly", "similarly",
  "likewise", "conversely", "notably", "importantly", "critically", "significantly", "finally",
  "specifically", "additionally", "furthermore", "nevertheless", "nonetheless", "meanwhile", "overall",
  "otherwise", "instead", "further", "hence", "there", "when", "while", "where", "although", "though",
  "despite", "notwithstanding", "unless", "whereas", "if", "after", "before", "or", "for",
  // The words that end a lead-in phrase
  "in", "on", "to", "by", "from", "as",
  // First words of the lead-in phrases ("Relying on", "According to", "Reversed in")
  ...OPENER_FIRST_WORDS,
]);

const isParticiple = (word: string) => /^[A-Z][a-z]{3,}ing$/.test(word);

/** A word as the lead-in list spells it: lowercase letters only. */
const lettersOf = (w: string) => w.toLowerCase().replace(/[^a-z]/g, "");

/**
 * True when `words` (the last of them a lowercase "in", "on", "to", "under", "by" or "from") are a
 * sentence-opening phrase: the words before the preposition are capitalised (lowercase "of", "for", "the" and
 * "and" may sit between them) and either hold a role noun ("The Court of Appeals in", "Justice Blackmun in")
 * or begin with an opener word ("Reversed in", "According to"). "Bank in Illinois" is not an opener.
 */
export function isOpenerPhrase(words: readonly string[]): boolean {
  const prep = words[words.length - 1];
  if (prep === undefined || !OPENER_PREPOSITIONS.has(prep)) return false;
  const run = words.slice(0, -1);
  if (run.length === 0) return false;
  const inside = new Set(["of", "for", "the", "and"]);
  if (!run.every((w) => /^[("“‘'\[]*[A-Z0-9]/.test(w) || inside.has(w))) return false;
  return run.some((w) => ROLE_NOUNS.has(lettersOf(w))) || OPENER_FIRST_WORDS.has(lettersOf(run[0]!));
}

/**
 * True when every word in `words` is a lead-in word, so the run can be dropped from the front of a plaintiff.
 * `sentenceInitial` says the run starts a sentence, which is what lets a first word ending in "-ing" count.
 */
export function isLeadInRun(words: readonly string[], sentenceInitial: boolean): boolean {
  if (words.length === 0) return false;
  if (isOpenerPhrase(words)) return true;
  return words.every(
    (w, i) =>
      LEAD_IN_WORDS.has(lettersOf(w)) || (i === 0 && sentenceInitial && isParticiple(w.replace(/[^A-Za-z]/g, ""))),
  );
}

/** Lowercase words that sit inside the second party's name; any other lowercase word ends it. */
const DEFENDANT_LOWERCASE = new Set([...NAME_CONNECTORS, "at", "by", "as", "with", "from", "into", "under", "over"]);

/** Words that say what kind of party it is, not which one: a plaintiff of only these is not a name. */
const GENERIC_WORDS = new Set(["co", "company", "inc", "corp", "corporation", "llc", "ltd", "lp", "of", "the", "and", "et", "al", "v"]);

const MAX_NAME_WORDS = 25;
const NAME_LOOKBACK = 600;
const VERSUS_ONLY = /\s(?:v|vs)\.?\s+/gi;
const CLOSERS = /["”’')\]]+$/;

/**
 * More Bluebook T6 forms a party name is written with ("Bell Atl. Corp.", "Gen. Motors", "Pac. Gas & Elec.").
 * They are read only here, capitalized and with their period, to keep a name whole: the comparison table
 * expands a word with or without its period, and "am", "gen" and "sec" are also words. Without "Atl." the
 * name began at "Corp. v. Twombly" and the claim before it was lost (found 2027-01-01).
 */
const NAME_ABBREVIATIONS = new Set(
  "am amer assocs atl auth cas cent chem consol constr coop dev distrib elec equip exch fid fin found gen grp guar hous indem indus inv liab mach metro mktg mortg mut nat org pac pharm prods prot props sec sur twp util".split(" "),
);

/** An abbreviation that ends in a period without ending a sentence: "Co.", "Bros.", "U.S.A.", "Comm'n.". */
export function isAbbreviation(token: string): boolean {
  const bare = token.replace(CLOSERS, "").replace(/^[("'“‘\[]+/, "");
  if (isProtected(bare)) return true;
  const key = bare.replace(/[.'’]/g, "").toLowerCase();
  if (/^[A-Z][a-z]+\.$/.test(bare) && NAME_ABBREVIATIONS.has(key)) return true;
  return ABBREVIATIONS[key] !== undefined || /^(?:[A-Za-z]{1,2}\.){2,}$/.test(bare);
}

interface Tok {
  text: string;
  start: number;
  end: number;
}

function tokens(text: string): Tok[] {
  const out: Tok[] = [];
  for (const m of text.matchAll(/\S+/g)) out.push({ text: m[0], start: m.index!, end: m.index! + m[0].length });
  return out;
}

/**
 * Whether a word to the left of a name can be part of it; false ends the name's start. `left` is the word
 * before it, `next` the one after (the name's words so far, or "v." when this is the last word of the
 * plaintiff).
 */
function joinsName(tok: string, left: string | undefined, next: string): boolean {
  const lead = tok.replace(/^[("“‘'\[]+/, "");
  const closed = tok.replace(CLOSERS, "");
  const bare = lead.replace(CLOSERS, "").replace(/[.,]+$/, "");
  if (!bare) return false;
  const lower = bare.toLowerCase();
  // "ex rel." and "et al." end in a period without ending anything.
  if (lower === "rel" || lower === "al") return true;
  if (/[;:]$/.test(closed)) return false;
  // A sentence ends here, unless the period belongs to an abbreviation.
  if (/[?!]$/.test(closed)) return false;
  if (/\.$/.test(closed) && !isAbbreviation(tok)) return false;
  // A word that closes a quotation opened earlier ends a quoted passage: it is only part of a name when the
  // name's own title ends in a quotation, which must be the word right before "v.".
  if (/["”’]$/.test(tok) && !/^["“‘]/.test(tok) && next !== "v." && next !== "vs." && next !== "v" && next !== "vs") {
    return false;
  }
  if (/\)$/.test(tok) && /\d/.test(tok)) return false;
  if (/^\d+$/.test(bare)) {
    // "Route 675": a number inside a name stands after a word. A year or page of an earlier citation has
    // punctuation around it, or follows another number.
    return bare === tok && left !== undefined && /^[A-Z]/.test(left);
  }
  if (/,$/.test(closed)) {
    if (LEAD_INS.has(lower) || /ly$/.test(lower) || /^[a-z]/.test(lead)) return false;
  }
  if (lower === "in" && next.toLowerCase() === "re") return true;
  if (/^[A-Z]/.test(lead) && (lower === "in" || lower === "on")) return false;
  if (NOT_NAME.has(lower) && !NAME_CONNECTORS.has(lower)) return false;
  if (/^[A-Z0-9]/.test(lead)) return /[A-Za-z]/.test(lead);
  return NAME_CONNECTORS.has(lower);
}

/**
 * Where a plaintiff really starts: past a capitalised opening phrase that ends in a lowercase preposition
 * ("The Court in", "The Court of Appeals in", "Justice Blackmun in", "According to"; see `isOpenerPhrase`),
 * and then past the lead-in words that open the sentence ("Importantly", "Following", "Because of"). Never
 * past the last word, and never to leave only generic words ("Co."). Returns the index of the first token that
 * belongs to the name.
 */
function afterOpeners(toks: Tok[], first: number): number {
  const isCap = (t: Tok) => /^[("“‘'\[]*[A-Z0-9]/.test(t.text);
  let at = first;
  for (let j = toks.length - 2; j > at; j--) {
    if (!OPENER_PREPOSITIONS.has(toks[j]!.text) || !isCap(toks[j + 1]!)) continue;
    if (isOpenerPhrase(toks.slice(at, j + 1).map((t) => t.text))) {
      at = j + 1;
      break;
    }
  }
  // The text before the name ends a sentence (or there is none), so a leading "-ing" word is a lead-in.
  const prior = toks[first - 1]?.text;
  const sentenceInitial = at === first && (prior === undefined || /[.!?:;,)]["”’')\]]*$/.test(prior));
  while (at < toks.length - 1) {
    const word = toks[at]!.text;
    const lead = LEAD_IN_WORDS.has(lettersOf(word)) && isCap(toks[at]!);
    const participle = sentenceInitial && at === first && isParticiple(word.replace(/[^A-Za-z]/g, ""));
    if (!lead && !participle) break;
    // Leave a name, not just "Co." or "Inc.".
    const rest = toks.slice(at + 1).map((t) => lettersOf(t.text));
    if (rest.every((w) => w === "" || GENERIC_WORDS.has(w))) break;
    at += 1;
  }
  return at;
}

/**
 * The case name that ends right before a citation, read from the text: "Aspen Mining & Smelting Co. v.
 * Billings" before "150 U.S. 31". The extractor cuts names short at an ampersand, a comma, "ex rel.", an
 * apostrophe or a quotation mark, and runs on past a sentence that ends in a word it does not know ("... by
 * the Naturalization Act. United States v. Schwimmer"), so the name is read here: the last "v." before the
 * citation, then back over the words that can be part of a name until a sentence ends or a word that cannot
 * be (a signal, a lowercase word, a year). Returns null when the text before the citation does not look like
 * `A v. B,` (the caller then keeps what the extractor said). `start` is the offset in `text` of the name's
 * first character.
 */
export function caseNameBefore(text: string, coreStart: number): { name: string; start: number } | null {
  const end = Math.max(0, Math.min(coreStart, text.length));
  const from = Math.max(0, end - NAME_LOOKBACK);
  const head = text.slice(from, end).replace(/[\s,]+$/, "");
  let split: RegExpExecArray | null = null;
  for (const m of head.matchAll(VERSUS_ONLY)) split = m as RegExpExecArray;
  if (!split) return null;

  // "In re Gault" and "Ex parte Wisner" have no second party: a "v." name earlier in the sentence is another
  // case's, never theirs.
  const lastSingle = [...head.matchAll(/(?:^|\s)(?:In re|Ex parte|In the Matter of|Matter of)\s/gi)].pop();
  if (lastSingle && lastSingle.index! > split.index) return null;

  const defendant = head.slice(split.index + split[0].length);
  const defTokens = tokens(defendant);
  if (defTokens.length === 0 || defTokens.length > MAX_NAME_WORDS) return null;
  // The second party ends at the first clause break: a comma and then a lowercase word, or a lowercase word
  // no name holds ("also", "controls", "held"). The name must then run right up to the citation.
  for (let i = 0; i < defTokens.length; i++) {
    const word = defTokens[i]!.text.replace(/^[("“‘'\[]+/, "");
    if (/^[a-z]/.test(word) && !DEFENDANT_LOWERCASE.has(word.replace(/[^a-z.&]/g, "").replace(/\.$/, "")) && !DEFENDANT_LOWERCASE.has(word.replace(/[^a-z&]/g, ""))) {
      return null;
    }
    if (/,$/.test(defTokens[i]!.text) && /^[a-z]/.test(defTokens[i + 1]?.text ?? "")) return null;
  }
  // Anything but the second party's name (a parenthetical, an earlier cite, a clause break) is not `A v. B,`.
  if (/[;()\[\]]|\d+\s+[A-Z][\w.' ]*\s+\d/.test(defendant)) return null;
  for (let i = 0; i < defTokens.length - 1; i++) {
    const t = defTokens[i]!.text.replace(CLOSERS, "");
    if (/[.?!]$/.test(t) && !isAbbreviation(t) && !/^(?:rel|al)\.$/i.test(t)) return null;
  }

  const left = head.slice(0, split.index);
  const toks = tokens(left);
  let first = toks.length;
  while (first > 0 && toks.length - first < MAX_NAME_WORDS) {
    const tok = toks[first - 1]!;
    const accepted = joinsName(tok.text, toks[first - 2]?.text, toks[first]?.text ?? "v.");
    if (!accepted) break;
    first -= 1;
    // An opening parenthesis or bracket begins the name's clause: it goes no further back.
    if (/^[(\[]/.test(tok.text)) break;
  }
  first = afterOpeners(toks, first);
  while (first < toks.length && LEADING_FILLER.has(toks[first]!.text.toLowerCase().replace(/[^a-z]/g, "")) && /^[a-z]/.test(toks[first]!.text)) {
    first += 1;
  }
  if (first >= toks.length) return null;

  const startInHead = toks[first]!.start;
  const nameStart = from + startInHead + (toks[first]!.text.match(/^[("\[]+/)?.[0].length ?? 0);
  const name = text
    .slice(nameStart, from + head.length)
    .replace(/\s+/g, " ")
    .trim();
  // A quotation inside the name must open and close inside it.
  const straight = (name.match(/"/g) ?? []).length;
  if (straight % 2 !== 0 || (name.match(/“/g) ?? []).length !== (name.match(/”/g) ?? []).length) return null;
  return { name, start: nameStart };
}
