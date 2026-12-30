import { quotedWordCount, sourceWords, type CheckResult, type Passage } from "@spector/core";
import type { ClaimAudit, SupportVerdict } from "./contracts";
import type { EvidenceLedger } from "./ledger";

/** Fewer words of an opinion than this say nothing about what it holds ("the court held"). */
const MIN_OPINION_QUOTE_WORDS = 4;
/** One word of a record ("the", "patient") says nothing either, unless the record says no more than that ("Denied."). */
const MIN_RECORD_QUOTE_WORDS = 2;

/**
 * The passage's own words behind a reviewer's supporting quote, or null when it isn't proof: not there word for word,
 * part of a word, or a scrap. A record's cited passage can be two words long ("No fracture."), so its quote may be too.
 */
function proof(passage: Passage, quote: string): string | null {
  const enough = passage.sourceKind === "record" ? Math.min(MIN_RECORD_QUOTE_WORDS, quotedWordCount(passage.text)) : MIN_OPINION_QUOTE_WORDS;
  if (quotedWordCount(quote) < enough) return null;
  return sourceWords(passage.text, quote);
}

type Leaning = "support" | "partial" | "against";

function leaning(v: SupportVerdict): Leaning {
  if (v === "supported") return "support";
  if (v === "partially_supported") return "partial";
  return "against";
}

/**
 * Turns auditor (and optional tie-breaker) verdicts into the proposition_support check
 * (PLAN.md §3.4 rule 3: green only on agreement).
 *
 * - The reviewer whose verdict stands must quote supporting text that actually appears in a cited passage
 *   (`proof`). If its quote is not there, or is a scrap, its evidence is unverified, so the result rounds down.
 *   What is shown is the source's words, not the reviewer's copy of them.
 * - Auditor and tie-breaker disagree → uncertain (amber).
 */
export function propositionSupportCheck(params: {
  audit: ClaimAudit;
  tiebreak?: ClaimAudit;
  citedPassageIds: readonly string[];
  ledger: EvidenceLedger;
}): CheckResult {
  const { audit, tiebreak, citedPassageIds, ledger } = params;
  const base = { kind: "proposition_support" as const };

  const opinions = [audit, ...(tiebreak ? [tiebreak] : [])];
  const leanings = new Set(opinions.map((o) => leaning(o.verdict)));

  if (leanings.size > 1) {
    return {
      ...base,
      outcome: "uncertain",
      performedBy: "tiebreaker_model",
      reason: `Independent reviewers disagreed on whether the source supports this (${opinions
        .map((o) => o.verdict.replace(/_/g, " "))
        .join(" vs. ")}).`,
    };
  }

  // The reviewer whose verdict stands also gives its reason and supporting words.
  const decider = tiebreak ?? audit;
  const verdict = decider.verdict;
  const performedBy = tiebreak ? "tiebreaker_model" : "auditor_model";

  if (verdict === "unsupported" || verdict === "contradicted") {
    return {
      ...base,
      outcome: "fail",
      performedBy,
      reason:
        verdict === "contradicted"
          ? `The cited source says the opposite: ${decider.reason}`
          : `The cited source does not support this: ${decider.reason}`,
    };
  }

  let passage: Passage | undefined;
  let quote: string | null = null;
  for (const id of citedPassageIds) {
    passage = ledger.get(id);
    quote = passage ? proof(passage, decider.supportingQuote) : null;
    if (quote !== null) break;
  }

  if (!passage || quote === null) {
    return {
      ...base,
      outcome: "uncertain",
      performedBy,
      reason: "The reviewer's supporting quote could not be found in the cited source.",
    };
  }

  if (verdict === "partially_supported") {
    return {
      ...base,
      outcome: "warn",
      performedBy,
      reason: `Partly supported: ${decider.reason}`,
      evidencePassageId: passage.id,
      evidenceText: quote,
    };
  }

  return {
    ...base,
    outcome: "pass",
    performedBy,
    reason: "An independent reviewer confirmed the source supports this.",
    evidencePassageId: passage.id,
    evidenceText: quote,
  };
}
