import type { ComposedAnswer, ComposedClaim } from "./contracts";
import type { EvidenceLedger } from "./ledger";

export type LedgerViolation =
  | { claimId: string; problem: "unknown_passage"; passageId: string }
  | { claimId: string; problem: "legal_claim_without_citation" }
  | { claimId: string; problem: "quote_not_in_cited_passages"; quote: string }
  | { claimId: string; problem: "duplicate_claim_id" };

export interface LedgerCheck {
  /** Claims that passed every deterministic guard and may go on to the auditor. */
  accepted: ComposedClaim[];
  /** Claims that must be repaired or removed. */
  rejected: ComposedClaim[];
  violations: LedgerViolation[];
}

/**
 * Deterministic guard between the composer and the auditor (PLAN.md §3.4 rules 1 and 8).
 * Runs before any model judges support, so a citation outside the ledger can never reach a user.
 */
export function checkAgainstLedger(answer: ComposedAnswer, ledger: EvidenceLedger): LedgerCheck {
  const violations: LedgerViolation[] = [];
  const accepted: ComposedClaim[] = [];
  const rejected: ComposedClaim[] = [];
  const seen = new Set<string>();

  for (const claim of answer.claims) {
    const before = violations.length;

    if (seen.has(claim.id)) violations.push({ claimId: claim.id, problem: "duplicate_claim_id" });
    seen.add(claim.id);

    for (const pid of claim.passageIds) {
      if (!ledger.has(pid)) violations.push({ claimId: claim.id, problem: "unknown_passage", passageId: pid });
    }

    if (claim.kind === "legal" && claim.passageIds.length === 0) {
      violations.push({ claimId: claim.id, problem: "legal_claim_without_citation" });
    }

    const cited = claim.passageIds.map((id) => ledger.get(id)?.text ?? "");
    for (const quote of extractQuotes(claim.text)) {
      if (!cited.some((t) => quoteAppearsIn(t, quote))) {
        violations.push({ claimId: claim.id, problem: "quote_not_in_cited_passages", quote });
      }
    }

    (violations.length === before ? accepted : rejected).push(claim);
  }

  return { accepted, rejected, violations };
}

/** Text inside straight or curly double quotes, at least 4 words (shorter quotes are usually terms). */
export function extractQuotes(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/["“]([^"”]+)["”]/g)) {
    const q = m[1]?.trim();
    if (q && q.split(/\s+/).length >= 4) out.push(q);
  }
  return out;
}

/**
 * Normalization for quote comparison: whitespace, curly quotes and dashes only. Wording, case and
 * punctuation are NOT normalized — a quote that differs in words is a misquote. The verify service
 * does the full ellipsis-aware match with a diff; this is the fast pre-filter.
 */
export function normalizeForQuote(s: string): string {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Whether `quote` appears verbatim in `text`. The only alteration allowed is the one legal citation
 * style permits without changing meaning: the case of the quote's first letter, written plainly or
 * bracketed ("[t]he risk…"). Every other difference counts as a misquote.
 */
export function quoteAppearsIn(text: string, quote: string): boolean {
  const haystack = normalizeForQuote(text);
  const q = normalizeForQuote(quote).replace(/^\[([A-Za-z])\]/, "$1");
  if (q.length === 0) return false;
  const first = q.charAt(0);
  const rest = q.slice(1);
  return haystack.includes(first.toLowerCase() + rest) || haystack.includes(first.toUpperCase() + rest);
}

/** Openers and phrases that signal sycophancy (PLAN.md §3.5 rule 6). */
const SYCOPHANCY_PATTERNS: Array<{ id: string; pattern: RegExp }> = [
  { id: "praise_question", pattern: /\b(great|excellent|fantastic|good|insightful) question\b/i },
  { id: "absolutely_right", pattern: /\byou(?:'re| are) (?:absolutely|completely|totally) (?:right|correct)\b/i },
  { id: "apology_for_correctness", pattern: /\bI apologi[sz]e for (?:the|any) confusion\b/i },
  { id: "happy_to_help", pattern: /\bI(?:'d| would) be (?:happy|glad|delighted) to help\b/i },
  { id: "certainly_opener", pattern: /^(?:certainly|absolutely|of course)[!,.]/i },
];

export interface LintFinding {
  id: string;
  match: string;
}

export function lintSycophancy(text: string): LintFinding[] {
  const findings: LintFinding[] = [];
  for (const { id, pattern } of SYCOPHANCY_PATTERNS) {
    const m = text.match(pattern);
    if (m) findings.push({ id, match: m[0] });
  }
  return findings;
}

/** Removes a flattering opening sentence. Body text is never rewritten (it may be quoted law). */
export function stripSycophanticOpener(text: string): string {
  const firstSentence = text.match(/^[^.!?\n]*[.!?]\s*/)?.[0];
  if (firstSentence && lintSycophancy(firstSentence).length > 0) return text.slice(firstSentence.length);
  return text;
}
