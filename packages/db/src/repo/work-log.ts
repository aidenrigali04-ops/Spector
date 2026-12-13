import type { SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isRlsRefusal, type Actor } from "./errors";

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
  /** Input written to the prompt cache. */
  cacheWriteTokens: number;
  costUsd: number;
  durationMs: number;
  /** Milliseconds to the first streamed text; null when nothing streamed. */
  firstTokenMs: number | null;
  servedByFallback: boolean;
  outcome: string;
}

export type WorkRow = WorkRecord & { id: string };

/**
 * Records one call. Members can't write the log: this is the server path (`private.record_work`, server role
 * only). The member and firm go in the transaction's session, not the row; the function checks the member
 * may use the firm, matter, chat and check named. Throws without a firm and member, or when it refuses.
 */
export async function recordWork(db: SpectorDb, e: WorkRecord): Promise<void> {
  if (!e.firmId || !e.memberId) throw new Error("A work log entry needs a firm and a member.");
  const { firmId, memberId } = e;
  await db.asServer(async (q) => {
    await q.query("select set_config('request.jwt.claim.sub', $1, true), set_config('spector.firm_id', $2, true)", [memberId, firmId]);
    await q.query(
      `select private.record_work($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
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
        Math.round(e.cacheWriteTokens),
        e.firstTokenMs === null ? null : Math.round(e.firstTokenMs),
      ],
    );
  });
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
  cacheWriteTokens: number;
  costUsd: string | number;
  durationMs: number;
  firstTokenMs: number | null;
  servedByFallback: boolean;
  outcome: string;
}

const COLUMNS = `id::text as id, at, purpose, workspace_id::text as "firmId", member_id::text as "memberId",
  matter_id::text as "matterId", run_ref as "runId", conversation_id::text as "conversationId", tier,
  input_tokens as "inputTokens", output_tokens as "outputTokens", cache_read_tokens as "cacheReadTokens",
  cache_write_tokens as "cacheWriteTokens", cost_usd as "costUsd", duration_ms as "durationMs",
  first_token_ms as "firstTokenMs", served_by_fallback as "servedByFallback", outcome`;

/**
 * Newest first, of one matter when `matterId` is given, from `since` on. `scope` "mine" (the default): the
 * actor's own rows. "firm": every row of the firm that passes the wall, for an owner or admin only (anyone
 * else is refused, 42501), with a chat's or check's id blank wherever the actor couldn't open it. `conversationId`
 * and `until` (scope "mine" only): one chat's rows, and those before a time.
 */
export async function listWork(
  db: SpectorDb,
  a: Actor,
  opts: { scope?: "mine" | "firm"; matterId?: string; conversationId?: string; since?: string; until?: string; limit: number },
): Promise<WorkRow[]> {
  const params: unknown[] = [a.firmId, opts.matterId ?? null, opts.since ?? null, Math.max(1, Math.min(500, Math.floor(opts.limit)))];
  if (opts.scope !== "firm") params.push(opts.conversationId ?? null, opts.until ?? null);
  const sql =
    opts.scope === "firm"
      ? `select ${COLUMNS} from private.firm_work_log($1::uuid, $2::uuid, $3::timestamptz, $4::integer)`
      : `select ${COLUMNS} from public.ai_work_log
         where workspace_id = $1 and ($2::uuid is null or matter_id = $2::uuid) and ($3::timestamptz is null or at >= $3::timestamptz)
           and ($5::uuid is null or conversation_id = $5::uuid) and ($6::timestamptz is null or at < $6::timestamptz)
         order by at desc, id desc limit $4`;
  const r = await db.asMember(a.userId, (q) => q.query<RawRow>(sql, params));
  return r.rows.map((x) => ({
    ...x,
    at: (x.at instanceof Date ? x.at : new Date(x.at)).toISOString(),
    costUsd: Number(x.costUsd),
  }));
}

/**
 * One chat's AI calls, when each started and what it was for, for anyone who can open the chat (its owner, or a member
 * it is shared with): its Defense Report's "AI used". Nothing else of a row. Null when the member can't open the chat.
 */
export async function chatWorkPurposes(
  db: SpectorDb,
  a: Actor,
  conversationId: string,
  opts: { since?: string; until?: string } = {},
): Promise<{ at: string; purpose: string }[] | null> {
  if (!isUuid(conversationId)) return null;
  try {
    const r = await db.asMember(a.userId, (q) =>
      q.query<{ at: Date | string; purpose: string }>(
        "select at, purpose from private.chat_work_purposes($1::uuid, $2::timestamptz, $3::timestamptz)",
        [conversationId, opts.since ?? null, opts.until ?? null],
      ),
    );
    return r.rows.map((x) => ({ at: (x.at instanceof Date ? x.at : new Date(x.at)).toISOString(), purpose: x.purpose }));
  } catch (err) {
    if (isRlsRefusal(err)) return null;
    throw err;
  }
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
