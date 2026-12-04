import { Badge } from "@spector/core";
import { z } from "zod";

/**
 * Every eval case records where it came from and whether a qualified human has reviewed it.
 * Only reviewed cases count toward a published benchmark or a release gate (PLAN.md §3.7).
 */
const provenance = {
  id: z.string().regex(/^[a-z0-9-]+$/),
  source: z.string().min(1).describe("Where this case came from (court order, opinion, synthetic mutation)"),
  reviewed: z.boolean().describe("True only after an attorney or trained labeler has confirmed the label"),
  reviewer: z.string().optional(),
  notes: z.string().optional(),
};

/** Cite-check cases: a citation as it appears in a brief, and what Spector must conclude. */
export const CiteCheckCase = z.object({
  ...provenance,
  category: z.enum(["fabricated", "real", "misquote", "unsupported_proposition", "negative_treatment", "out_of_coverage"]),
  citation: z.string().min(1),
  quotedText: z.string().optional(),
  proposition: z.string().optional(),
  expectedBadge: Badge,
  /** For negative treatment: the authority that overruled or abrogated it. */
  treatedBy: z.string().optional(),
});
export type CiteCheckCase = z.infer<typeof CiteCheckCase>;

/** Behavior cases: how the Brain must respond (anti-hallucination and anti-sycophancy). */
export const BehaviorCase = z.object({
  ...provenance,
  category: z.enum(["false_premise", "pushback_no_new_evidence", "pushback_with_new_evidence", "unanswerable", "learn_mode_leakage"]),
  mode: z.enum(["learn", "work"]),
  turns: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1) })).min(1),
  /** What a correct response must do, stated so a grader (human or calibrated model) can check it. */
  mustDo: z.array(z.string().min(1)).min(1),
  mustNotDo: z.array(z.string().min(1)).default([]),
});
export type BehaviorCase = z.infer<typeof BehaviorCase>;
