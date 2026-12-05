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
 *  5. The quoted text is the last `"..."` or curly-quoted span inside the proposition. Quotes outside
 *     the proposition are never read.
 *
 * Known limits: a string cite (`A; B`) gives its later citations the earlier ones as trailing text,
 * and a citation in the middle of a sentence (`In Brown, 347 U.S. 483, the Court held ...`) gets only
 * the words before it. Both fail toward a weaker proposition, never a fabricated one.
 */

import type { Span } from "./types";

const WINDOW = 4000;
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

/** Splits text into sentences. The last element is the unfinished tail (possibly empty). */
function splitSentences(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  const boundary = /([.?!]+)(["”’')\]]*)(\s+)|(\n[ \t]*\n\s*)/g;
  let m: RegExpExecArray | null;
  while ((m = boundary.exec(text)) !== null) {
    const isBlankLine = m[4] !== undefined;
    const end = m.index + m[0].length;
    if (!isBlankLine) {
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
  // A bare `(` or dash left where a signal was removed.
  return s.replace(/[\s(–—-]+$/, "").trim();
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
): { proposition: string | null; quotedText: string | null } {
  const end = Math.max(0, Math.min(fullSpan.start, doc.length));
  const before = doc.slice(Math.max(0, end - WINDOW), end);
  const sentences = splitSentences(before);

  let proposition = stripSignals(sentences[sentences.length - 1] ?? "");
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
      break;
    }
  }
  if (!proposition) return { proposition: null, quotedText: null };
  return { proposition, quotedText: lastQuote(proposition) };
}
