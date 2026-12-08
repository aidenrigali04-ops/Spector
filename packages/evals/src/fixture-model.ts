import { FIXED_ROLES, userText, type ClaimAudit, type StructuredModel, type StructuredRequest, type StructuredResult } from "@spector/brain";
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
 * - Treatment passages: `negative` for a case the overruled table lists (quoting the passage's sentence that
 *   says overruled), `neutral` otherwise. A table case rarely reaches it: the table settles it first.
 */
export class FixtureModel implements StructuredModel {
  calls = 0;

  constructor(private readonly kase: CiteCheckCase) {}

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls += 1;
    const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
    if (req.binding === FIXED_ROLES.auditor || req.binding === FIXED_ROLES.tiebreaker) {
      const claimId = CLAIM_RE.exec(userText(req.user))?.[1] ?? "";
      const opinion = OPINION_RE.exec(userText(req.user))?.[1] ?? "";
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
    if (req.binding === FIXED_ROLES.treatmentPassage) {
      return { data: req.schema.parse(fixtureTreatmentLabel(userText(req.user), this.kase.category === "negative_treatment")), usage, servedByFallback: false };
    }
    throw new Error("The fixture model has no answer for this request.");
  }
}

const PASSAGE_RE = /<passage [^>]*>\n([\s\S]*)\n<\/passage>/;

/**
 * The fixture reader's label for one flagged passage: never a judgment. `negative` quotes the passage's first
 * sentence that says "overrul", copied from the passage so code finds it; with no such sentence, neutral.
 */
export function fixtureTreatmentLabel(user: string, negative: boolean) {
  const passage = PASSAGE_RE.exec(user)?.[1] ?? "";
  const sentence = negative ? (passage.match(/[^.]*\boverrul[^.]*\./i)?.[0] ?? "").trim() : "";
  return sentence
    ? { label: "negative", signal: "overruled", byThisOpinion: false, quote: sentence, reason: "Fixture verdict: the overruled table lists this case." }
    : { label: "neutral", signal: "none", byThisOpinion: false, quote: "", reason: "Fixture verdict: no sign of negative treatment." };
}
