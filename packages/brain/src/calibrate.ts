import type { CheckResult } from "@spector/core";
import type { ClaimAudit, SupportVerdict } from "./contracts";
import { quoteAppearsIn } from "./guards";
import type { EvidenceLedger } from "./ledger";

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
 * - The auditor must quote supporting text that actually appears in a cited passage. If its quote
 *   is not there, the auditor's own evidence is unverified, so the result rounds down.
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

  const quote = decider.supportingQuote.trim();
  const passage = citedPassageIds
    .map((id) => ledger.get(id))
    .find((p) => p && quote.length > 0 && quoteAppearsIn(p.text, quote));

  if (!passage) {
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
