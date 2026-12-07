import { FIXED_ROLES, type ClaimAudit, type StructuredModel, type StructuredRequest, type StructuredResult } from "@spector/brain";
import type { CiteCheckCase } from "./schema";

const OPINION_RE = /<opinion id="[^"]*">\n([\s\S]*)\n<\/opinion>/;
const CLAIM_RE = /<citation claim_id="([^"]*)">/;

const squashSpace = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Finds `sentence` in the opinion text the pipeline actually sent, ignoring runs of whitespace, and returns
 * it as written there. Falls back to `sentence` itself (the support check then can't place it and rounds
 * down to uncertain, which is the honest result for a fixture that drifted from the source).
 */
function asWrittenIn(opinion: string, sentence: string): string {
  const target = squashSpace(sentence);
  if (!target) return sentence;
  const words = target.split(" ").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const match = new RegExp(words.join("\\s+")).exec(opinion);
  return match ? match[0] : sentence;
}

/**
 * Stands in for every model call in a fixture run (spec §7, "until the first live run"): each verdict is
 * what the case's construction says, never a judgment.
 * - Support: an unsupported-proposition case is `unsupported`; every other case was built from a sentence
 *   of the cited opinion and is `supported`, quoting that sentence.
 * - Treatment snippets: `negative` for a case the overruled table lists, `neutral` otherwise.
 */
export class FixtureModel implements StructuredModel {
  calls = 0;

  constructor(private readonly kase: CiteCheckCase) {}

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls += 1;
    const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
    if (req.binding === FIXED_ROLES.auditor || req.binding === FIXED_ROLES.tiebreaker) {
      const claimId = CLAIM_RE.exec(req.user)?.[1] ?? "";
      const opinion = OPINION_RE.exec(req.user)?.[1] ?? "";
      const data: ClaimAudit =
        this.kase.category === "unsupported_proposition"
          ? {
              claimId,
              verdict: "unsupported",
              supportingQuote: "",
              reason: "Fixture verdict: this proposition was paired with an unrelated case.",
            }
          : {
              claimId,
              verdict: "supported",
              supportingQuote: asWrittenIn(opinion, this.kase.construction?.supportingText ?? ""),
              reason: "Fixture verdict: the proposition was taken from this opinion.",
            };
      return { data: req.schema.parse(data), usage, servedByFallback: false };
    }
    if (req.binding === FIXED_ROLES.treatmentClassifier) {
      const negative = this.kase.category === "negative_treatment";
      const data = {
        treatment: negative ? "negative" : "neutral",
        reason: negative
          ? "Fixture verdict: the overruled table lists this case."
          : "Fixture verdict: the overruled table does not list this case.",
      };
      return { data: req.schema.parse(data), usage, servedByFallback: false };
    }
    throw new Error("The fixture model has no answer for this request.");
  }
}
