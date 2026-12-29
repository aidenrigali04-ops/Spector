/*
 * A matter's fee budget (M5, Slice 5c): how much of it is used, and whether that calls for a word. Browser-safe;
 * `private.tell_budgets` in the database tells the lead at the same two marks.
 */

/** From 80% of the budget it is near, and from all of it over. */
export type BudgetState = "under" | "near" | "over";

export function budgetState(usedCents: number, budgetCents: number): { state: BudgetState; percent: number; leftCents: number } {
  return {
    state: usedCents >= budgetCents ? "over" : usedCents * 100 >= budgetCents * 80 ? "near" : "under",
    // Rounded down, so 79.9% never reads as the mark it hasn't reached.
    percent: Math.floor((usedCents * 100) / budgetCents),
    leftCents: budgetCents - usedCents,
  };
}
