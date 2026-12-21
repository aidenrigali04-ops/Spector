import { z } from "zod";

/*
 * O: Firm operations, slice 7. A matter's case theory and its intake assumptions.
 *
 * A theory is the claimed issues, each with a priority, the assumptions it rests on and the evidence that supports
 * it. An attorney publishes versions, each with a reason; any two can be compared. The database checks the same
 * shape (private.theory_content_ok), so these limits must match it.
 */

export const THEORY_PRIORITIES = ["high", "medium", "low"] as const;
export type TheoryPriority = (typeof THEORY_PRIORITIES)[number];

export const PRIORITY_LABEL: Record<TheoryPriority, string> = { high: "High", medium: "Medium", low: "Low" };

export const THEORY_LIMITS = {
  summary: 5000,
  issues: 50,
  title: 300,
  lines: 30,
  line: 1000,
  reason: 1000,
} as const;

const Line = z.string().trim().min(1).max(THEORY_LIMITS.line);

export const TheoryIssueSchema = z.object({
  key: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(THEORY_LIMITS.title),
  priority: z.enum(THEORY_PRIORITIES),
  assumptions: z.array(Line).max(THEORY_LIMITS.lines),
  evidence: z.array(Line).max(THEORY_LIMITS.lines),
});

export const TheoryContentSchema = z
  .object({
    summary: z.string().trim().max(THEORY_LIMITS.summary),
    issues: z.array(TheoryIssueSchema).max(THEORY_LIMITS.issues),
  })
  .refine((c) => new Set(c.issues.map((i) => i.key)).size === c.issues.length, { message: "Each issue needs its own key." });

export type TheoryIssue = z.infer<typeof TheoryIssueSchema>;
export type TheoryContent = z.infer<typeof TheoryContentSchema>;

export const EMPTY_THEORY: TheoryContent = { summary: "", issues: [] };

/** A theory as the editor holds it, tidied for publishing: blank lines and issues without a title are dropped. */
export function tidyTheory(content: TheoryContent): TheoryContent {
  const lines = (list: string[]) => list.map((l) => l.trim()).filter(Boolean);
  return {
    summary: content.summary.trim(),
    issues: content.issues
      .filter((i) => i.title.trim())
      .map((i) => ({ ...i, title: i.title.trim(), assumptions: lines(i.assumptions), evidence: lines(i.evidence) })),
  };
}

export type IssueField = "title" | "priority" | "assumptions" | "evidence" | "order";
export type IssueChange =
  | { key: string; status: "added"; after: TheoryIssue }
  | { key: string; status: "removed"; before: TheoryIssue }
  | { key: string; status: "changed"; before: TheoryIssue; after: TheoryIssue; fields: IssueField[] }
  | { key: string; status: "same"; before: TheoryIssue; after: TheoryIssue };

export type TheoryComparison = {
  summaryChanged: boolean;
  issues: IssueChange[];
  /** Whether anything differs at all. */
  changed: boolean;
};

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * How `after` differs from `before`, issue by issue (matched by key). Issues come in `after`'s order, with removed
 * ones after them in `before`'s order.
 */
export function compareTheories(before: TheoryContent, after: TheoryContent): TheoryComparison {
  const earlier = new Map(before.issues.map((issue, index) => [issue.key, { issue, index }]));
  const laterKeys = new Set(after.issues.map((i) => i.key));
  const kept = before.issues.filter((i) => laterKeys.has(i.key)).map((i) => i.key);
  const issues: IssueChange[] = [];
  let keptIndex = 0;
  for (const issue of after.issues) {
    const was = earlier.get(issue.key);
    if (!was) {
      issues.push({ key: issue.key, status: "added", after: issue });
      continue;
    }
    const fields: IssueField[] = [];
    if (was.issue.title !== issue.title) fields.push("title");
    if (was.issue.priority !== issue.priority) fields.push("priority");
    if (!sameList(was.issue.assumptions, issue.assumptions)) fields.push("assumptions");
    if (!sameList(was.issue.evidence, issue.evidence)) fields.push("evidence");
    if (kept[keptIndex] !== issue.key) fields.push("order");
    keptIndex += 1;
    issues.push(
      fields.length
        ? { key: issue.key, status: "changed", before: was.issue, after: issue, fields }
        : { key: issue.key, status: "same", before: was.issue, after: issue },
    );
  }
  for (const issue of before.issues) {
    if (!laterKeys.has(issue.key)) issues.push({ key: issue.key, status: "removed", before: issue });
  }
  const summaryChanged = before.summary !== after.summary;
  return { summaryChanged, issues, changed: summaryChanged || issues.some((i) => i.status !== "same") };
}

/** The lines added to and taken from a list, for showing a changed issue's assumptions or evidence. */
export function lineChanges(before: string[], after: string[]): { added: string[]; removed: string[] } {
  const was = new Set(before);
  const now = new Set(after);
  return { added: after.filter((l) => !was.has(l)), removed: before.filter((l) => !now.has(l)) };
}

/* ───────────────────────────── the review list after a change ───────────────────────────── */

/** What a reviewer says of an open task or deadline after the theory changed. Nothing here cancels anything. */
export const REVIEW_VERDICTS = ["still_relevant", "reassess", "newly_important"] as const;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

export const VERDICT_LABEL: Record<ReviewVerdict | "proposed", string> = {
  still_relevant: "Still relevant",
  reassess: "Reassess",
  newly_important: "Newly important",
  proposed: "New work proposed",
};

/* ───────────────────────────── intake assumptions ───────────────────────────── */

export const ASSUMPTION_STATES = ["known", "unknown", "investigable", "confirmed_absent"] as const;
export type AssumptionState = (typeof ASSUMPTION_STATES)[number];

export const ASSUMPTION_STATE_LABEL: Record<AssumptionState, string> = {
  known: "Known",
  unknown: "Unknown",
  investigable: "Investigable",
  confirmed_absent: "Confirmed absent",
};

export const ASSUMPTION_LIMITS = { topic: 200, value: 1000, origin: 300, affects: 300, milestone: 200, note: 1000 } as const;

export type AssumptionFacts = {
  state: AssumptionState;
  value: string | null;
};

/** Whether an assumption has moved since intake: its state or what is known about it. */
export function assumptionMoved(original: AssumptionFacts, current: AssumptionFacts): boolean {
  return original.state !== current.state || (original.value ?? "") !== (current.value ?? "");
}

/** A known assumption needs what is known. Every other state may carry a note of what's been learned so far. */
export function assumptionProblem(facts: AssumptionFacts): string | null {
  if (facts.state === "known" && !facts.value?.trim()) return "Say what is known.";
  return null;
}
