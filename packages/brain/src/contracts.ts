import { z } from "zod";

/**
 * Structured contracts between Brain roles. Models return these via structured outputs; code
 * consumes them. Keep them small and explicit: every field here is something code checks.
 */

export const ComposedClaim = z.object({
  id: z.string().describe("Stable claim id, e.g. C1, C2"),
  text: z.string().describe("One assertion. Quoted language must appear verbatim in a cited passage."),
  kind: z
    .enum(["legal", "framing"])
    .describe("legal = statement about the law or a source (must cite); framing = structure or questions (no cites)"),
  passageIds: z.array(z.string()).describe("Evidence ledger passage IDs that support this claim"),
});
export type ComposedClaim = z.infer<typeof ComposedClaim>;

export const ComposedAnswer = z.object({
  claims: z.array(ComposedClaim),
  insufficientEvidence: z
    .object({
      reason: z.string(),
      missing: z.array(z.string()).describe("What authority or facts would be needed"),
    })
    .nullable()
    .describe("Set when the ledger cannot answer the question. Null when it can."),
});
export type ComposedAnswer = z.infer<typeof ComposedAnswer>;

export const SupportVerdict = z.enum(["supported", "partially_supported", "unsupported", "contradicted"]);
export type SupportVerdict = z.infer<typeof SupportVerdict>;

export const ClaimAudit = z.object({
  claimId: z.string(),
  verdict: SupportVerdict,
  supportingQuote: z
    .string()
    .describe("Exact text copied from the cited passage that supports the claim. Empty string if none."),
  reason: z.string().describe("One or two sentences explaining the verdict"),
});
export type ClaimAudit = z.infer<typeof ClaimAudit>;

export const AuditReport = z.object({ audits: z.array(ClaimAudit) });
export type AuditReport = z.infer<typeof AuditReport>;

export const PremiseCheck = z.object({
  premises: z.array(
    z.object({
      statement: z.string().describe("An assumption embedded in the user's request"),
      status: z.enum(["supported", "false", "unverified"]),
      correction: z.string().nullable(),
      passageIds: z.array(z.string()),
    }),
  ),
});
export type PremiseCheck = z.infer<typeof PremiseCheck>;
