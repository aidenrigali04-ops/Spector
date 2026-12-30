import type { CheckResult } from "@spector/core";
import { courtInfo, stateOfCourt } from "@spector/sources";
import type { ResolvedCase } from "../lookup";
import type { FoundCitation } from "../types";
import { bluebookCourtKey, courtKey, sameCourt } from "./court";
import { anchoredNameMatch } from "./name-anchor";
import { anotherStatesCase, normalizeCaseName } from "./names";

const result = (outcome: CheckResult["outcome"], reason: string): CheckResult => ({
  kind: "metadata",
  outcome,
  performedBy: "code",
  reason,
});

/**
 * Compares the court the brief gives with the source's, only when both are known (ruling R23): an unknown
 * court is never a mismatch. A court is compared when the brief gives a CourtListener court id the sources
 * package knows ("scotus", "ca9"). Against a source that supplies an id the two ids must be equal. Against
 * one that names its court in words (the Caselaw Access Project) the brief's court is read into the same
 * kind of key (Supreme Court, circuit, district and place) and the keys compared; a court that cannot be
 * read with certainty is not compared. A federal court cited for a case the source files under a state's
 * courts is a mismatch, since the source's jurisdiction is known. Court written in prose ("Supreme Court")
 * is a match only on exact normalized equality with the source's court name and is otherwise not comparable,
 * never a mismatch: "Supreme Court" is also the name of 50 state courts. Null means not comparable.
 */
function courtMatches(c: FoundCitation, rc: ResolvedCase): boolean | null {
  const brief = (c.court ?? "").trim();
  if (!(rc.courtId || rc.courtName)) return null;
  if (!brief) {
    // No court id, but the citation's parenthetical names a court we can read.
    const written = c.courtText ? bluebookCourtKey(c.courtText) : null;
    if (!written) return null;
    const theirs = courtKey(rc.courtName);
    if (theirs) return sameCourt(written, theirs);
    return rc.federal === false ? false : null;
  }
  const id = brief.toLowerCase();
  const info = courtInfo(id);
  if (info.federal) {
    if (rc.courtId) return id === rc.courtId;
    const ours = courtKey(info.name);
    const theirs = courtKey(rc.courtName);
    if (ours && theirs) return sameCourt(ours, theirs);
    return rc.federal === false ? false : null;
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

  if (c.caseName || c.nameContext) {
    // The text before the citation is read against the source's own name (`anchoredNameMatch`); a citation
    // that carries only a name (no text) is read as "<name>,".
    const same = anchoredNameMatch(c.nameContext ?? `${c.caseName},`, c.extractorName ?? c.caseName, rc.name);
    // "State v. Smith" is any state's: a brief that says which is held to the court's, when that's a state court we know.
    const written = c.extractorName ?? c.caseName;
    const otherState =
      same === true && written !== undefined && rc.federal === false && anotherStatesCase(written, rc.name, stateOfCourt(rc.courtId) ?? rc.courtName);
    if (otherState) problems.push(`The source's ${rc.name} is from another state's court`);
    else if (same === true) matched.push("case name");
    else if (same === false) problems.push(`The source names this case ${rc.name}`);
  }

  if (c.year && rc.year) {
    if (c.year === rc.year) matched.push("year");
    else problems.push(`The brief gives the year as ${c.year}. The source says ${rc.year}`);
  }

  if ((c.court || c.courtText) && (rc.courtId || rc.courtName)) {
    const same = courtMatches(c, rc);
    if (same === true) matched.push("court");
    else if (same === false) {
      problems.push(
        // The court's name, not our id for it ("ca5" means nothing to a reader).
        `The brief gives the court as ${c.court ? courtInfo(c.court).name : c.courtText}. The source says ${rc.courtName || rc.courtId}`,
      );
    }
  }

  // CourtListener resolves a page inside a case to that case, so a brief can cite a case's page 333 and be
  // "found". Only when the case's whole range is known can the cited first page be called wrong.
  const cited = /^\d+$/.test(c.page?.trim() ?? "") ? Number(c.page!.trim()) : null;
  if (
    cited !== null &&
    rc.firstPage !== null &&
    rc.lastPage !== null &&
    cited > rc.firstPage &&
    cited <= rc.lastPage
  ) {
    problems.push(`This case starts on page ${rc.firstPage}, not ${cited}`);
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
