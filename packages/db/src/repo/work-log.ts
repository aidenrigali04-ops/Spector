import type { SpectorDb } from "../types";
import type { Actor } from "./errors";

/**
 * The AI work log (`ai_work_log`): one row per model call. The same shape as `@spector/brain`'s
 * `WorkLogEntry` (this package does not depend on brain; the app passes one for the other). Written as the
 * member, read with row-level security: your own rows, the firm's for an owner or admin, and a matter's
 * rows only for someone who can read that matter.
 */
export interface WorkRecord {
  at: string;
  purpose: string;
  firmId: string | null;
  memberId: string | null;
  matterId: string | null;
  runId: string | null;
  conversationId: string | null;
  /** The spend ledger's tier name ("top", "mid", "small", "auditor"). */
  tier: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  costUsd: number;
  durationMs: number;
  servedByFallback: boolean;
  outcome: string;
}

export type WorkRow = WorkRecord & { id: string };

/** Records one call as its member. Throws without a firm and member, or when row-level security refuses it. */
export async function recordWork(db: SpectorDb, e: WorkRecord): Promise<void> {
  if (!e.firmId || !e.memberId) throw new Error("A work log entry needs a firm and a member.");
  await db.asMember(e.memberId, (q) =>
    q.query(
      `insert into public.ai_work_log (workspace_id, member_id, matter_id, conversation_id, run_ref, purpose, tier,
         input_tokens, output_tokens, cache_read_tokens, cost_usd, duration_ms, served_by_fallback, outcome, at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        e.firmId,
        e.memberId,
        e.matterId,
        e.conversationId,
        e.runId,
        e.purpose,
        e.tier,
        Math.round(e.inputTokens),
        Math.round(e.outputTokens),
        Math.round(e.cacheReadTokens),
        e.costUsd,
        Math.round(e.durationMs),
        e.servedByFallback,
        e.outcome,
        e.at,
      ],
    ),
  );
}

interface RawRow {
  id: string;
  at: Date | string;
  purpose: string;
  firmId: string;
  memberId: string;
  matterId: string | null;
  runId: string | null;
  conversationId: string | null;
  tier: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  costUsd: string | number;
  durationMs: number;
  servedByFallback: boolean;
  outcome: string;
}

/** Newest first: what `a` may read in their firm, of one matter when `matterId` is given, from `since` on. */
export async function listWork(
  db: SpectorDb,
  a: Actor,
  opts: { matterId?: string; since?: string; limit: number },
): Promise<WorkRow[]> {
  const r = await db.asMember(a.userId, (q) =>
    q.query<RawRow>(
      `select id::text as id, at, purpose, workspace_id::text as "firmId", member_id::text as "memberId",
              matter_id::text as "matterId", run_ref as "runId", conversation_id::text as "conversationId", tier,
              input_tokens as "inputTokens", output_tokens as "outputTokens", cache_read_tokens as "cacheReadTokens",
              cost_usd as "costUsd", duration_ms as "durationMs", served_by_fallback as "servedByFallback", outcome
       from public.ai_work_log
       where workspace_id = $1 and ($2::uuid is null or matter_id = $2::uuid) and ($3::timestamptz is null or at >= $3::timestamptz)
       order by at desc, id desc limit $4`,
      [a.firmId, opts.matterId ?? null, opts.since ?? null, Math.max(1, Math.min(500, Math.floor(opts.limit)))],
    ),
  );
  return r.rows.map((x) => ({
    ...x,
    at: (x.at instanceof Date ? x.at : new Date(x.at)).toISOString(),
    costUsd: Number(x.costUsd),
  }));
}

/** A work log sink over the firm database (structurally `@spector/brain`'s `WorkLogSink`). */
export function workLogSink(db: SpectorDb): { record(entry: WorkRecord): Promise<void> } {
  return { record: (entry) => recordWork(db, entry) };
}

/**
 * Who ran a check, by its workflow run id: the member its work-log rows are written as. Null for a run with
 * no firm row (a visitor's check, a chat's check). Read as the server: ids only.
 */
export async function workLogActorForRun(db: SpectorDb, runRef: string): Promise<Actor | null> {
  const r = await db.asServer((q) =>
    q.query<{ userId: string; firmId: string }>(
      `select created_by::text as "userId", workspace_id::text as "firmId" from public.verification_runs
       where run_ref = $1 and task = 'cite_check' limit 1`,
      [runRef],
    ),
  );
  return r.rows[0] ?? null;
}
