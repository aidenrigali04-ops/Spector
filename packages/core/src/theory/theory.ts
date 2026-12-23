/*
 * Case theory and intake assumptions (O: Firm operations, slice 7): words, and the comparison of two versions.
 * Browser-safe; the database keeps every version and decides who reads it.
 */

export type IssuePriority = "high" | "medium" | "low";
export interface TheoryIssue {
  title: string;
  priority: IssuePriority;
}
export interface TheoryEvidence {
  label: string;
  note?: string;
}
export interface TheoryParts {
  issues: TheoryIssue[];
  assumptions: string[];
  evidence: TheoryEvidence[];
}

export const ISSUE_PRIORITY_LABELS: Record<IssuePriority, string> = { high: "High", medium: "Medium", low: "Low" };

export type ReviewVerdict = "still_relevant" | "reassess" | "newly_important" | "new_work";
export const REVIEW_VERDICT_LABELS: Record<ReviewVerdict, string> = {
  still_relevant: "Still relevant",
  reassess: "Reassess",
  newly_important: "Newly important",
  new_work: "New work",
};

export type AssumptionState = "known" | "unknown" | "investigable" | "confirmed_absent";
export const ASSUMPTION_STATES: readonly AssumptionState[] = ["known", "unknown", "investigable", "confirmed_absent"];
export const ASSUMPTION_STATE_LABELS: Record<AssumptionState, string> = {
  known: "Known",
  unknown: "Unknown",
  investigable: "Investigable",
  confirmed_absent: "Confirmed absent",
};

export interface TheoryDiff {
  issuesAdded: TheoryIssue[];
  issuesRemoved: TheoryIssue[];
  priorityChanged: { title: string; from: IssuePriority; to: IssuePriority }[];
  assumptionsAdded: string[];
  assumptionsRemoved: string[];
  evidenceAdded: TheoryEvidence[];
  evidenceRemoved: TheoryEvidence[];
}

const key = (s: string) => s.trim().toLowerCase();

/** What changed from version `a` to version `b`: issues by title (case aside), assumptions and evidence by text. */
export function diffTheory(a: TheoryParts, b: TheoryParts): TheoryDiff {
  const aIssues = new Map(a.issues.map((i) => [key(i.title), i]));
  const bIssues = new Map(b.issues.map((i) => [key(i.title), i]));
  const aAssume = new Set(a.assumptions.map(key));
  const bAssume = new Set(b.assumptions.map(key));
  const evKey = (e: TheoryEvidence) => `${key(e.label)}\u0000${key(e.note ?? "")}`;
  const aEv = new Set(a.evidence.map(evKey));
  const bEv = new Set(b.evidence.map(evKey));
  return {
    issuesAdded: b.issues.filter((i) => !aIssues.has(key(i.title))),
    issuesRemoved: a.issues.filter((i) => !bIssues.has(key(i.title))),
    priorityChanged: b.issues.flatMap((i) => {
      const was = aIssues.get(key(i.title));
      return was && was.priority !== i.priority ? [{ title: i.title, from: was.priority, to: i.priority }] : [];
    }),
    assumptionsAdded: b.assumptions.filter((s) => !aAssume.has(key(s))),
    assumptionsRemoved: a.assumptions.filter((s) => !bAssume.has(key(s))),
    evidenceAdded: b.evidence.filter((e) => !aEv.has(evKey(e))),
    evidenceRemoved: a.evidence.filter((e) => !bEv.has(evKey(e))),
  };
}

/** Whether two versions read the same. */
export const theorySame = (d: TheoryDiff) => Object.values(d).every((list) => list.length === 0);
