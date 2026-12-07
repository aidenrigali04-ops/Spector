import type { CheckResult } from "@spector/core";
import { SpendRefusal } from "../../spend/errors";
import type { OpinionText } from "@spector/sources";
import { propositionSupportCheck } from "../../calibrate";
import { ClaimAudit } from "../../contracts";
import { scrubIdentityLeaks } from "../../identity";
import { EvidenceLedger } from "../../ledger";
import { FIXED_ROLES } from "../../profiles";
import { BrainError, RunStoppedError, type StructuredModel } from "../../providers/types";
import {
  MAX_OPINION_CHARS,
  SUPPORT_MAX_TOKENS,
  supportSystemLayers,
  supportUserTurn,
} from "../prompts/support";
import type { FoundCitation } from "../types";
import type { OpinionUnavailable } from "./quote";

const NO_PROPOSITION = "Couldn't tell what point this citation supports";
const COULD_NOT_FINISH = "The support review couldn't finish";
const CUT_SHORT =
  "No support was found, but the opinion text was cut short, so it may lie in the part not read";

const uncertain = (reason: string, performedBy: CheckResult["performedBy"]): CheckResult => ({
  kind: "proposition_support",
  outcome: "uncertain",
  performedBy,
  reason,
});

/**
 * Proposition support: does the opinion say what the brief cites it for. An independent reviewer reads the
 * whole opinion (as data) and must quote the passage that supports the point; `propositionSupportCheck`
 * then turns the verdicts into a result and refuses a quote that is not in the opinion. A second reviewer
 * runs when the first is not plainly satisfied, or always when `tiebreakAlways` is set. A tooling problem
 * is uncertain, never a finding against the brief.
 */
export async function supportCheck(
  c: FoundCitation,
  opinion: OpinionText | OpinionUnavailable,
  model: StructuredModel,
  opts: { tiebreakAlways: boolean },
): Promise<CheckResult> {
  const proposition = c.proposition?.trim();
  if (!proposition) return uncertain(NO_PROPOSITION, "code");
  if ("unavailable" in opinion) return uncertain(opinion.unavailable, "code");
  if (opinion.text.trim().length === 0) {
    return uncertain("The opinion text was empty, so support couldn't be reviewed", "code");
  }

  const cut = opinion.text.length > MAX_OPINION_CHARS;
  const text = cut ? opinion.text.slice(0, MAX_OPINION_CHARS) : opinion.text;
  const truncated = opinion.truncated || cut;

  const passageId = `${opinion.sourceId}:full`;
  const ledger = new EvidenceLedger([
    {
      id: passageId,
      sourceId: opinion.sourceId,
      sourceKind: "opinion",
      sourceLabel: c.caseName ?? c.fullText,
      text,
      url: opinion.url,
    },
  ]);

  const request = {
    system: supportSystemLayers(),
    user: supportUserTurn({
      claimId: c.id,
      caseName: c.caseName ?? c.fullText,
      proposition,
      opinionText: text,
      passageId,
    }),
    schema: ClaimAudit,
    maxTokens: SUPPORT_MAX_TOKENS,
  };

  // Reviewer reasons are shown to users, so an identity leak is scrubbed before it can reach a result.
  const clean = (a: ClaimAudit): ClaimAudit => ({ ...a, claimId: c.id, reason: scrubIdentityLeaks(a.reason, "auto") });

  let audit: ClaimAudit | undefined;
  let tiebreak: ClaimAudit | undefined;
  try {
    audit = clean((await model.generate({ ...request, binding: FIXED_ROLES.auditor, context: { purpose: "support_audit" } })).data);
    if (audit.verdict !== "supported" || opts.tiebreakAlways) {
      tiebreak = clean((await model.generate({ ...request, binding: FIXED_ROLES.tiebreaker, context: { purpose: "support_tiebreak" } })).data);
    }
  } catch (err) {
    // A spend stop is never one check's problem: it fails the run (pipeline.ts). Nor is a stop by the owner:
    // it ends the stage and is never an "uncertain" result.
    if (err instanceof BrainError && !(err instanceof SpendRefusal) && !(err instanceof RunStoppedError)) {
      return uncertain(COULD_NOT_FINISH, audit ? "tiebreaker_model" : "auditor_model");
    }
    throw err;
  }

  const result = propositionSupportCheck({
    audit,
    ...(tiebreak ? { tiebreak } : {}),
    citedPassageIds: [passageId],
    ledger,
  });
  if (truncated && result.outcome === "fail") {
    return uncertain(CUT_SHORT, result.performedBy);
  }
  return result;
}

