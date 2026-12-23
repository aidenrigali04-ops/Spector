import type { ProposalItem } from "./review";

/**
 * Durable events and resume (F track, slice 3). An event reports a change by ids, states and revisions: it never
 * carries a note's text or a document's body. A consumer's job for it is claimed under a lease, checked against
 * the record as it now stands, and ends one of five ways.
 */
export interface WorkflowEvent {
  id: number;
  topic: string;
  subjectKind: string;
  subjectId: string;
  previousState: string | null;
  state: string | null;
  previousRevision: string | null;
  revision: string | null;
  actorId: string | null;
  cause: string;
  causeId: string | null;
  occurredAt: string;
}

export interface NewWorkflowEvent {
  firmId: string;
  topic: string;
  subjectKind: string;
  subjectId: string;
  clientId?: string | null;
  matterId?: string | null;
  previousState?: string | null;
  state?: string | null;
  previousRevision?: string | null;
  revision?: string | null;
  actorId?: string | null;
  cause: string;
  causeId?: string | null;
}

export interface WorkflowConsumerSettings {
  name: string;
  version: number;
  /** What the work is, in the words the recovery list shows: "Follow-up after a signed agreement". */
  label: string;
  topics: string[];
  enabled?: boolean;
  maxAttempts?: number;
  maxElapsedSeconds?: number;
  maxCostCents?: number;
}

/** A job in a worker's hands: the lease is the worker's until it finishes, waits, fails or runs out of time. */
export interface ClaimedJob {
  id: string;
  attempt: number;
  checkpoint: Record<string, unknown>;
  /** The review run this job asked a person to decide, once every proposal in it is decided. */
  runId: string | null;
  onBehalfOf: string | null;
  firmId: string;
  clientId: string | null;
  matterId: string | null;
  event: WorkflowEvent;
}

export const JOB_STATUSES = ["queued", "running", "waiting", "done", "skipped", "cancelled", "exhausted"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** What a consumer's handler answers for one claimed job. A handler may ask a person; it has no way to decide. */
export type JobStep =
  | { do: "done" }
  | { do: "skip"; reason: string }
  | { do: "wait"; seconds: number; checkpoint: Record<string, unknown>; costCents?: number }
  | { do: "ask"; title: string; items: ProposalItem[]; checkpoint?: Record<string, unknown> };

/** One row of the recovery list: a job that ran out of tries, time or budget. */
export interface RecoveryJob {
  id: string;
  consumer: string;
  version: number;
  label: string;
  topic: string;
  reason: string | null;
  lastError: string | null;
  attempts: number;
  clientId: string | null;
  clientName: string | null;
  matterId: string | null;
  matterName: string | null;
  stoppedAt: string;
}

const REASONS: Record<string, string> = {
  attempts: "It failed on every try.",
  elapsed: "It ran out of time.",
  cost: "It reached its spending limit.",
};
/** Why a job is on the recovery list, in words. */
export function recoveryReason(reason: string | null): string {
  return REASONS[reason ?? ""] ?? "It stopped before finishing.";
}
