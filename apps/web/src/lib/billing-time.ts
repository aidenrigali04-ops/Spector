import type { BillableKind, WorkState } from "@spector/core";

/*
 * Time, expenses and rates as the screens read them (M5, Slice 2a). Browser-safe: types only.
 */

export interface WorkItem {
  kind: "time" | "expense";
  id: string;
  matterId: string;
  matterNumber: string | null;
  matterName: string;
  clientName: string;
  personId: string;
  personName: string;
  /** YYYY-MM-DD: the day worked or spent. */
  day: string;
  /** Time: minutes as worked. */
  minutes: number | null;
  /** Expenses: how many. */
  quantity: number | null;
  /** Time: cents an hour. Expenses: cents each. */
  rateCents: number;
  amountCents: number;
  description: string;
  billable: BillableKind;
  expenseType: string | null;
  hasReceipt: boolean;
  /** Time: its UTBMS codes, if it has any. */
  taskCode: string | null;
  activityCode: string | null;
  state: WorkState;
  invoiceId: string | null;
  invoiceNumber: string | null;
  version: number;
  /** The reader can only view its matter now, so it's no longer theirs to change. */
  viewOnly?: boolean;
}

export interface TimeMatter {
  id: string;
  number: string | null;
  name: string;
  clientName: string;
}

export interface TimerState {
  matterId: string;
  matterLabel: string;
  narrative: string;
  running: boolean;
  /** Seconds run when it was read; a running timer adds the time since `readAt`. */
  elapsedSeconds: number;
  readAt: string;
}

export interface RateRow {
  id: string;
  timekeeperId: string;
  timekeeperName: string;
  scope: "default" | "client" | "matter";
  scopeId: string | null;
  scopeName: string | null;
  rateCents: number;
  effectiveFrom: string;
}

export const matterLabel = (m: { number: string | null; name: string }) => (m.number ? `${m.number} · ${m.name}` : m.name);
