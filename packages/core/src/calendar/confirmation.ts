/*
 * Confirmed deadlines (M2, Slice 7a). A critical deadline stays "Pending verification" until an attorney who didn't
 * prepare it enters the same date independently. The database keeps the reviews and decides the state
 * (public.deadline_review); this file has the words. Dates are YYYY-MM-DD.
 */
import { shortDate } from "./deadlines";

export type ReviewState = "pending" | "confirmed" | "disagree";

/** What a critical deadline rests on: a confirmation counts only for the inputs it saw. */
export interface DeadlineInputs {
  triggerEvent: string | null;
  triggerDate: string | null;
  triggerSource: string | null;
  jurisdiction: string | null;
  rule: string | null;
  countDays: number | null;
  due: string;
}

/** The state's own words, for chips, Schedule, search and paper. */
export const REVIEW_LABEL: Record<ReviewState, string> = {
  pending: "Pending verification",
  disagree: "Dates disagree",
  confirmed: "Confirmed",
};

/** How the date was counted, in the order the card lists it. Court holidays wait for the rules engine. */
export function countingAssumptions(countDays: number | null): string[] {
  if (countDays === null) return ["The date was typed, not counted: check it against the rule."];
  return [
    "Calendar days.",
    countDays < 0 ? "A last day on a weekend moves to the weekday before." : "A last day on a weekend moves to the next weekday.",
    "Court holidays aren't counted in: check them.",
  ];
}

const WHAT_CHANGED: [keyof DeadlineInputs, string][] = [
  ["triggerDate", "trigger moved"],
  ["triggerEvent", "trigger renamed"],
  ["triggerSource", "trigger's source changed"],
  ["countDays", "count changed"],
  ["rule", "rule changed"],
  ["jurisdiction", "jurisdiction changed"],
];

/** What changed since a confirmation, in words: "trigger moved", "count changed"; "date moved" when only the date did. */
export function changedInputs(before: DeadlineInputs, now: DeadlineInputs): string[] {
  const changed = WHAT_CHANGED.filter(([key]) => (before[key] ?? null) !== (now[key] ?? null)).map(([, words]) => words);
  if (changed.length === 0 && before.due !== now.due) return ["date moved"];
  return changed;
}

export interface ReviewSummary {
  state: ReviewState;
  inputs: DeadlineInputs;
  confirmed: { date: string; by: string; inputs: DeadlineInputs } | null;
  disagreed: { date: string; by: string } | null;
  /** How many members may confirm it. */
  confirmers: number;
}

/**
 * The card's sentence about a critical deadline's review:
 * - "Confirmed by Dev Patel."
 * - "Dates disagree: Rachel Lee counted Dec 21, 2026."
 * - "Confirmed Dec 18, 2026 by Dev Patel. Now Dec 21, 2026 (trigger moved): not yet confirmed."
 * - "Not yet confirmed by a second attorney."
 * and, when no one may confirm it, why it stays pending.
 */
export function reviewSentence(r: ReviewSummary): string {
  if (r.state === "confirmed") return r.confirmed ? `Confirmed by ${r.confirmed.by}.` : "Confirmed.";
  const nobody = r.confirmers === 0 ? " No one else here may confirm it: it needs an attorney who didn't prepare it." : "";
  if (r.state === "disagree" && r.disagreed) return `Dates disagree: ${r.disagreed.by} counted ${shortDate(r.disagreed.date)}.${nobody}`;
  if (r.confirmed) {
    const why = changedInputs(r.confirmed.inputs, r.inputs);
    return `Confirmed ${shortDate(r.confirmed.date)} by ${r.confirmed.by}. Now ${shortDate(r.inputs.due)}${why.length ? ` (${why.join(", ")})` : ""}: not yet confirmed.${nobody}`;
  }
  return `Not yet confirmed by a second attorney.${nobody}`;
}
