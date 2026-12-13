import { z } from "zod";
import { TreatmentStatus } from "./treatment";

/**
 * The six independent checks every citation goes through (PLAN.md §4).
 * Each produces its own result with evidence; the badge is derived from all of them.
 */
export const CHECK_KINDS = [
  "existence",
  "metadata",
  "pin_cite",
  "quote_fidelity",
  "proposition_support",
  "treatment",
] as const;

export const CheckKind = z.enum(CHECK_KINDS);
export type CheckKind = z.infer<typeof CheckKind>;

/**
 * Outcome of a single check.
 *
 * - pass:            checked and confirmed
 * - not_applicable:  check does not apply (e.g. quote_fidelity when nothing is quoted)
 * - warn:            checked; a real problem short of failure (e.g. negative treatment, partial support)
 * - uncertain:       could not decide (verifiers disagree, ambiguous match). Rounds DOWN to amber.
 * - fail:            checked and wrong (fake case, misquote, unsupported proposition)
 * - out_of_coverage: the source is outside Spector's verified coverage, so the check could not run
 */
export const CheckOutcome = z.enum([
  "pass",
  "not_applicable",
  "warn",
  "uncertain",
  "fail",
  "out_of_coverage",
]);
export type CheckOutcome = z.infer<typeof CheckOutcome>;

/** Who performed the check. Code checks are deterministic; model checks are judgment calls. */
export const CheckPerformer = z.enum(["code", "auditor_model", "tiebreaker_model", "treatment_graph"]);
export type CheckPerformer = z.infer<typeof CheckPerformer>;

export const CheckResult = z.object({
  kind: CheckKind,
  outcome: CheckOutcome,
  performedBy: CheckPerformer,
  /** Plain-language reason shown to the user when they open the badge. */
  reason: z.string().min(1),
  /** Passage the check relied on, when there is one. */
  evidencePassageId: z.string().optional(),
  /** Exact text from the source supporting the outcome (e.g. the matched quote, the holding). */
  evidenceText: z.string().optional(),
  /** Character-level diff for quote mismatches. */
  diff: z.string().optional(),
  /** The treatment check's structured status: its line, passages, sources and limits. */
  treatment: TreatmentStatus.optional(),
});
export type CheckResult = z.infer<typeof CheckResult>;
