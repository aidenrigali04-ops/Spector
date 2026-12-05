import type { CheckResult } from "@spector/core";
import type { ResolvedCase } from "../lookup";
import type { FoundCitation } from "../types";
import { firstPartyMatches, normalizeCaseName } from "./names";

const result = (outcome: CheckResult["outcome"], reason: string): CheckResult => ({
  kind: "metadata",
  outcome,
  performedBy: "code",
  reason,
});

/** A court id as eyecite writes it ("scotus", "ca9"): lowercase letters and digits only. */
const looksLikeCourtId = (s: string) => /^[a-z][a-z0-9]*$/.test(s);

/**
 * Compares the court the brief gives with the source's. Returns null when they cannot be compared: either
 * side unknown, or a court written in prose ("9th Cir.") that is not an id and shares no words with the
 * source's court name, which is not evidence of a mismatch.
 */
function courtMatches(briefCourt: string, rc: ResolvedCase): boolean | null {
  const brief = briefCourt.trim();
  if (!brief) return null;
  if (looksLikeCourtId(brief)) {
    return rc.courtId ? brief === rc.courtId : null;
  }
  if (rc.courtId && brief.toLowerCase() === rc.courtId) return true;
  const sourceTokens = new Set(normalizeCaseName(rc.courtName));
  const briefTokens = normalizeCaseName(brief);
  if (sourceTokens.size === 0 || briefTokens.length === 0) return null;
  return briefTokens.every((t) => sourceTokens.has(t)) ? true : null;
}

/**
 * Metadata: the case name, year and court the brief gives against what the source holds. Whatever is
 * missing from the brief (or unknown at the source) is skipped; with nothing left to compare the result is
 * uncertain rather than a pass.
 */
export function metadataCheck(c: FoundCitation, rc: ResolvedCase): CheckResult {
  const problems: string[] = [];
  const matched: string[] = [];

  if (c.caseName) {
    const same = firstPartyMatches(c.caseName, rc.name);
    if (same === true) matched.push("case name");
    else if (same === false) problems.push(`The source names this case ${rc.name}`);
  }

  if (c.year && rc.year) {
    if (c.year === rc.year) matched.push("year");
    else problems.push(`The brief gives the year as ${c.year}. The source says ${rc.year}`);
  }

  if (c.court && (rc.courtId || rc.courtName)) {
    const same = courtMatches(c.court, rc);
    if (same === true) matched.push("court");
    else if (same === false) {
      problems.push(
        `The brief gives the court as ${c.court}. The source says ${rc.courtName || rc.courtId}`,
      );
    }
  }

  if (problems.length > 0) return result("fail", problems.join(". "));
  if (matched.length === 0) {
    return result(
      "uncertain",
      "The brief gives no case name, year or court that could be compared with the source",
    );
  }
  const list = matched.length === 1 ? matched[0]! : `${matched.slice(0, -1).join(", ")} and ${matched.at(-1)}`;
  return result("pass", `The ${list} ${matched.length === 1 ? "matches" : "match"} the source`);
}
