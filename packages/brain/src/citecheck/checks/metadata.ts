import type { CheckResult } from "@spector/core";
import { courtInfo } from "@spector/sources";
import type { ResolvedCase } from "../lookup";
import type { FoundCitation } from "../types";
import { caseNamesMatch, normalizeCaseName } from "./names";

const result = (outcome: CheckResult["outcome"], reason: string): CheckResult => ({
  kind: "metadata",
  outcome,
  performedBy: "code",
  reason,
});

/**
 * Compares the court the brief gives with the source's, only when it can be done soundly. A court is
 * compared when the brief gives a CourtListener court id the sources package knows ("scotus", "ca9") and
 * the source's id is known; the two ids must then be equal. Court written in prose ("Supreme Court") is
 * a match only on exact normalized equality with the source's court name and is otherwise not comparable,
 * never a mismatch: "Supreme Court" is also the name of 50 state courts. Null means not comparable.
 */
function courtMatches(briefCourt: string, rc: ResolvedCase): boolean | null {
  const brief = briefCourt.trim();
  if (!brief || !(rc.courtId || rc.courtName)) return null;
  const id = brief.toLowerCase();
  if (courtInfo(id).federal) {
    return rc.courtId ? id === rc.courtId : null;
  }
  const a = normalizeCaseName(brief);
  const b = normalizeCaseName(rc.courtName);
  return a.length > 0 && a.length === b.length && a.every((t, i) => t === b[i]) ? true : null;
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
    const same = caseNamesMatch(c.caseName, rc.name);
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
