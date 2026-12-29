import type { FeeTerms } from "../crm/pipeline";

/*
 * Billing runs (M5, Slice 5a): every matter's unbilled work up to a day, made into drafts at once. Browser-safe;
 * `billing_run_candidates` and `billing_run_create` in the database keep the same rules.
 */

/** Matters in one run, at most. */
export const RUN_MATTERS_MAX = 200;

/** The last day of the month before `today` (YYYY-MM-DD): what a run bills up to until someone picks another day. */
export function lastDayOfLastMonth(today: string): string {
  const [y, m] = today.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
}

/** Whether a matter's time is billed by the hour. On the other fee terms a run bills its expenses only. */
export function runBillsTime(terms: FeeTerms | null): boolean {
  return terms === null || terms === "hourly" || terms === "retainer";
}

/** Where a run's invoice stands, in the order someone works through them. */
export const RUN_STEPS = ["review", "asked", "ready", "open", "paid", "closed"] as const;
export type RunStep = (typeof RUN_STEPS)[number];
export const RUN_STEP_LABELS: Record<RunStep, string> = {
  review: "To review",
  asked: "Waiting for approval",
  ready: "Approved",
  open: "Finalized",
  paid: "Paid",
  closed: "Void or uncollectible",
};

export function runStep(i: { status: "draft" | "open" | "paid" | "void" | "uncollectible"; approval: "not_required" | "waiting" | "approved"; asked: boolean }): RunStep {
  if (i.status === "open" || i.status === "paid") return i.status;
  if (i.status !== "draft") return "closed";
  if (i.approval === "approved") return "ready";
  return i.approval === "waiting" && i.asked ? "asked" : "review";
}
