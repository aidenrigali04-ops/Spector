import type { ClaimedJob, NewWorkflowEvent, ProposalItem, RecoveryJob, WorkflowConsumerSettings } from "@spector/core";
import type { SpectorDb } from "../types";
import { isUuid } from "./clients";
import type { Actor } from "./errors";

/**
 * Durable events and resume (F track, slice 3). Everything but the recovery list and its Retry is the server's:
 * the database functions refuse a member's session. Each call is one transaction, so a claim, a checkpoint or
 * an ending is either written or not.
 */

/** Reports a change. Null when the same change (topic, record, revision, state) was already reported. */
export async function emitWorkflowEvent(db: SpectorDb, e: NewWorkflowEvent): Promise<number | null> {
  return db.asServer(async (q) => {
    const r = await q.query<{ id: string | null }>(
      `select public.workflow_event_emit($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)::text as id`,
      [e.firmId, e.topic, e.subjectKind, e.subjectId, e.clientId ?? null, e.matterId ?? null, e.previousState ?? null, e.state ?? null,
       e.previousRevision ?? null, e.revision ?? null, e.actorId ?? null, e.cause, e.causeId ?? null],
    );
    const id = r.rows[0]?.id;
    return id == null ? null : Number(id);
  });
}

/** Registers a consumer version, or changes its topics and limits. It gets jobs for events from now on. */
export async function setWorkflowConsumer(db: SpectorDb, c: WorkflowConsumerSettings): Promise<void> {
  await db.asServer((q) =>
    q.query(`select public.workflow_consumer_set($1, $2, $3, $4::text[], $5, $6, $7, $8)`, [
      c.name, c.version, c.label, c.topics, c.enabled ?? true, c.maxAttempts ?? 5, c.maxElapsedSeconds ?? 86400, c.maxCostCents ?? 0,
    ]),
  );
}

/** The kill switch: while stopped, no worker claims anything. Jobs, checkpoints and receipts stay as they are. */
export async function stopWorkflowClaims(db: SpectorDb, stopped: boolean): Promise<void> {
  await db.asServer((q) => q.query(`select public.workflow_claims_stop($1)`, [stopped]));
}

/** Claims the next job for this consumer version, or null: none ready, the consumer is off, or claims are stopped. */
export async function claimWorkflowJob(db: SpectorDb, consumer: string, version: number, worker: string, leaseSeconds = 60): Promise<ClaimedJob | null> {
  return db.asServer(async (q) => {
    const r = await q.query<{ job: ClaimedJob | string | null }>(`select public.workflow_job_claim($1, $2, $3, $4) as job`, [consumer, version, worker, leaseSeconds]);
    const job = r.rows[0]?.job ?? null;
    return typeof job === "string" ? (JSON.parse(job) as ClaimedJob) : job;
  });
}

/** Saves where the work got to and renews the lease; with `waitSeconds`, puts the job down until then. */
export async function checkpointWorkflowJob(
  db: SpectorDb,
  jobId: string,
  worker: string,
  checkpoint: Record<string, unknown>,
  opts: { waitSeconds?: number; costCents?: number; leaseSeconds?: number } = {},
): Promise<"ok" | "lost" | "exhausted"> {
  return db.asServer(async (q) => {
    const r = await q.query<{ s: "ok" | "lost" | "exhausted" }>(`select public.workflow_job_checkpoint($1, $2, $3::jsonb, $4, $5, $6) as s`, [
      jobId, worker, JSON.stringify(checkpoint), opts.waitSeconds ?? null, opts.costCents ?? 0, opts.leaseSeconds ?? 60,
    ]);
    return r.rows[0]!.s;
  });
}

/** Starts a review run in the actor's name and waits for it. Null when the lease is lost or the actor lost access. */
export async function askWorkflowJob(
  db: SpectorDb,
  jobId: string,
  worker: string,
  ask: { title: string; items: ProposalItem[]; checkpoint?: Record<string, unknown> },
): Promise<string | null> {
  return db.asServer(async (q) => {
    const r = await q.query<{ id: string | null }>(`select public.workflow_job_ask($1, $2, $3, $4::jsonb, $5::jsonb)::text as id`, [
      jobId, worker, ask.title, JSON.stringify(ask.items), JSON.stringify(ask.checkpoint ?? {}),
    ]);
    return r.rows[0]?.id ?? null;
  });
}

/** Ends a job. False when another worker holds it now: that worker's result stands. */
export async function finishWorkflowJob(db: SpectorDb, jobId: string, worker: string, outcome: "done" | "skipped", reason?: string): Promise<boolean> {
  return db.asServer(async (q) => (await q.query<{ ok: boolean }>(`select public.workflow_job_finish($1, $2, $3, $4) as ok`, [jobId, worker, outcome, reason ?? null])).rows[0]!.ok);
}

/** A failed try: queued again after a pause, or onto the recovery list. `error` is a short code, never content. */
export async function failWorkflowJob(db: SpectorDb, jobId: string, worker: string, error: string): Promise<"retry" | "exhausted" | "lost"> {
  return db.asServer(async (q) => (await q.query<{ s: "retry" | "exhausted" | "lost" }>(`select public.workflow_job_fail($1, $2, $3) as s`, [jobId, worker, error])).rows[0]!.s);
}

/** The firm's jobs that ran out, for an owner or admin, behind each matter's wall; empty for anyone else. */
export async function listRecoveryJobs(db: SpectorDb, m: Actor): Promise<RecoveryJob[]> {
  return db.asMember(m.userId, async (q) => {
    const r = await q.query<RecoveryJob & { version: number | string; attempts: number | string }>(
      `select j.id, j.consumer, j.consumer_version as version, j.label, j.topic, j.reason, j.last_error as "lastError", j.attempts,
              j.client_id as "clientId", c.name as "clientName", j.matter_id as "matterId", x.name as "matterName",
              to_char(j.updated_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "stoppedAt"
       from public.workflow_jobs j
       left join public.clients c on c.id = j.client_id
       left join public.matters x on x.id = j.matter_id
       where j.workspace_id = $1 and j.status = 'exhausted'
       order by j.updated_at desc, j.id
       limit 200`,
      [m.firmId],
    );
    return r.rows.map((j) => ({ ...j, version: Number(j.version), attempts: Number(j.attempts) }));
  });
}

/** Retry: sends an exhausted job back to the queue, carrying on from its checkpoint. */
export async function retryWorkflowJob(db: SpectorDb, m: Actor, jobId: string): Promise<{ status: "ok" } | { status: "not_found" }> {
  if (!isUuid(jobId)) return { status: "not_found" };
  const ok = await db.asMember(m.userId, async (q) => {
    if (!(await q.query(`select 1 from public.workflow_jobs where id = $1 and workspace_id = $2`, [jobId, m.firmId])).rows.length) return false;
    return (await q.query<{ ok: boolean | null }>(`select public.workflow_job_retry($1) as ok`, [jobId])).rows[0]?.ok === true;
  });
  return ok ? { status: "ok" } : { status: "not_found" };
}
