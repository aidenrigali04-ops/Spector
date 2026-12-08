import type { Badge, CheckKind, CheckOutcome, RunEvent } from "@spector/core";

/** Test fixtures for the results: a run's events from a short list of citations of each kind. */

export type CiteKind =
  | "verified"
  | "partly"
  | "pin_uncovered"
  | "treatment_unclear"
  | "not_found"
  | "mismatch"
  | "review"
  | "unchecked"
  | "pending";

export interface CiteSpec {
  id: string;
  outcome: CiteKind;
  rawText?: string;
}

export function cite(id: string, outcome: CiteKind, rawText?: string): CiteSpec {
  return { id, outcome, rawText };
}

const PASS: [CheckKind, CheckOutcome, string][] = [
  ["existence", "pass", "Found in the reports."],
  ["metadata", "pass", "Case name, court and year match."],
  ["pin_cite", "pass", "The pin cite is right."],
  ["quote_fidelity", "not_applicable", "Nothing is quoted."],
  ["proposition_support", "pass", "The opinion supports the point."],
  ["treatment", "pass", "No negative treatment found (as of 2026-12-06)"],
];

function checksFor(kind: CiteKind): { checks: [CheckKind, CheckOutcome, string, { evidenceText?: string; quotedText?: string }?][]; badge?: Badge } {
  const replace = (k: CheckKind, outcome: CheckOutcome, reason: string, extra?: { evidenceText?: string; quotedText?: string }) =>
    PASS.map(([kk, o, r]) => (kk === k ? ([kk, outcome, reason, extra] as const) : ([kk, o, r] as const))) as [
      CheckKind,
      CheckOutcome,
      string,
      { evidenceText?: string; quotedText?: string }?,
    ][];
  switch (kind) {
    case "verified":
      return { checks: PASS.map(([k, o, r]) => [k, o, r]), badge: "verified" };
    case "partly":
      return {
        checks: replace("treatment", "out_of_coverage", "State cases are outside the treatment search."),
        badge: "out_of_coverage",
      };
    case "pin_uncovered":
      // Everything passed, treatment included, but the pin cite couldn't be checked.
      return { checks: replace("pin_cite", "out_of_coverage", "The source has no page numbers."), badge: "out_of_coverage" };
    case "treatment_unclear":
      return {
        checks: replace("treatment", "uncertain", "Treatment couldn't be checked: CourtListener isn't available right now"),
        badge: "caution",
      };
    case "not_found":
      return { checks: [["existence", "fail", "No case with this citation was found."]], badge: "unverified" };
    case "mismatch":
      return {
        checks: replace("quote_fidelity", "fail", "One word differs from the opinion.", {
          evidenceText: "Separate educational facilities are inherently unequal.",
          quotedText: "Separate educational facilities are always unequal.",
        }),
        badge: "unverified",
      };
    case "review":
      return {
        checks: replace("treatment", "warn", "A later opinion may treat this case negatively.", {
          evidenceText: "We decline to follow the earlier holding.",
        }),
        badge: "caution",
      };
    case "unchecked":
      return { checks: [["existence", "out_of_coverage", "This court is outside Spector's coverage."]], badge: "out_of_coverage" };
    case "pending":
      return { checks: [] };
  }
}

/** A run's events. `spectorModel` is set on purpose: nothing may render it. */
export function runEvents(
  citations: CiteSpec[],
  { failed = false, running = false }: { failed?: boolean; running?: boolean } = {},
): RunEvent[] {
  let seq = 0;
  const at = "2026-12-06T10:00:00.000Z";
  const base = () => ({ runId: "run_1", seq: seq++, at });
  const events: RunEvent[] = [
    { ...base(), type: "run_started", task: "Check citations", spectorModel: "anton-3", mode: "thorough" },
  ];
  for (const c of citations) {
    const rawText = c.rawText ?? `Case ${c.id.toUpperCase()} v. Other, ${100 + c.id.charCodeAt(0)} U.S. 1 (1990)`;
    events.push({ ...base(), type: "citation_extracted", citationId: c.id, rawText });
    events.push({ ...base(), type: "source_opened", citationId: c.id, sourceId: `cl:${c.id}`, sourceLabel: `Case ${c.id.toUpperCase()} v. Other (U.S. 1990)` });
    const { checks, badge } = checksFor(c.outcome);
    for (const [kind, outcome, reason, extra] of checks) {
      events.push({ ...base(), type: "check_completed", citationId: c.id, kind, outcome, reason, ...extra });
    }
    if (badge) events.push({ ...base(), type: "badge_assigned", citationId: c.id, badge });
  }
  if (failed) events.push({ ...base(), type: "run_failed", error: "The source service stopped answering." });
  else if (!running) events.push({ ...base(), type: "run_completed", durationMs: 2100 });
  return events;
}
