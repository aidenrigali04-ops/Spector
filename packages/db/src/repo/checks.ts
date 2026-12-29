import type { Queryable, SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isViewOnly, type Actor } from "./errors";

/**
 * Checks as `verification_runs` rows (F6). A row is keyed by its workflow run id (`run_ref`); its state maps
 * running <-> `running`, finished <-> `completed`, stopped <-> `stopped`, not finished <-> `failed` (a run that
 * went missing is `failed` with no `completed_at`). Counts and the summary line live in `summary` as
 * `{ counts, line }`. `task` is `cite_check` and `spector_model` is `auto`: no provider or model id is stored.
 *
 * Every read and write as a member runs with row-level security (`can_read_run`): a filed check follows its
 * matter, an unfiled one is its author's alone. `"server"` (retention only) reads any owner's.
 */

export type CheckRunState = "running" | "finished" | "stopped" | "not_finished";

/** The same shape as the web app's `CheckRecord`, with the matter it is filed to. */
export interface CheckRunRow {
  id: string;
  documentName: string;
  pasted: boolean;
  mode: "quick" | "thorough";
  state: CheckRunState;
  startedAt: string;
  finishedAt: string | null;
  counts: Record<string, number> | null;
  summary: string | null;
  /** Who ran it. Server-side only. */
  ownerId: string;
  matter: { id: string; name: string } | null;
}

export interface NewCheckRun {
  runRef: string;
  documentName: string;
  pasted: boolean;
  mode: "quick" | "thorough";
  startedAt: string;
}

export interface CheckRunSettlement {
  state: Exclude<CheckRunState, "running">;
  /** Null only for a gone settlement. */
  finishedAt: string | null;
  counts: Record<string, number>;
  summary: string;
  gone?: boolean;
}

/** A local row to import: a `NewCheckRun` with how it stands and who ran it (null: the firm's owner). */
export interface LocalCheckRun extends NewCheckRun {
  state: CheckRunState;
  finishedAt: string | null;
  counts: Record<string, number> | null;
  summary: string | null;
  ownerId: string | null;
}

export type CheckActor = Actor | "server";

const STATUS: Record<Exclude<CheckRunState, "running">, string> = {
  finished: "completed",
  stopped: "stopped",
  not_finished: "failed",
};

interface RawRow {
  id: string;
  documentName: string;
  pasted: boolean;
  mode: string | null;
  status: string;
  startedAt: Date | string;
  finishedAt: Date | string | null;
  summary: { counts?: Record<string, number>; line?: string } | null;
  ownerId: string;
  matterId: string | null;
  matterName: string | null;
}

const SELECT = `
  select r.run_ref as id, coalesce(r.document_name, '') as "documentName", r.pasted, r.mode, r.status::text as status,
         r.started_at as "startedAt", r.completed_at as "finishedAt", r.summary, r.created_by::text as "ownerId",
         m.id::text as "matterId", m.name as "matterName"
  from public.verification_runs r
  left join public.matters m on m.id = r.matter_id`;
const CITE_CHECK = `r.task = 'cite_check' and r.run_ref is not null`;

const iso = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();

function toRow(r: RawRow): CheckRunRow {
  const state: CheckRunState =
    r.status === "completed" ? "finished" : r.status === "stopped" ? "stopped" : r.status === "failed" ? "not_finished" : "running";
  return {
    id: r.id,
    documentName: r.documentName,
    pasted: r.pasted,
    mode: r.mode === "thorough" ? "thorough" : "quick",
    state,
    startedAt: iso(r.startedAt),
    finishedAt: r.finishedAt === null ? null : iso(r.finishedAt),
    counts: r.summary?.counts ?? null,
    summary: r.summary?.line ?? null,
    ownerId: r.ownerId,
    matter: r.matterId && r.matterName !== null ? { id: r.matterId, name: r.matterName } : null,
  };
}

/** Runs `fn` as the member (row-level security), or as the server for retention. */
function as<T>(db: SpectorDb, a: CheckActor, fn: (q: Queryable) => Promise<T>): Promise<T> {
  return a === "server" ? db.asServer(fn) : db.asMember(a.userId, fn);
}

/** The firm filter: a member reads within their firm; the server, any. */
const firmOf = (a: CheckActor): string | null => (a === "server" ? null : a.firmId);

/** Records a started check for the member, unfiled. Adding the same run again changes nothing. */
export async function addCheckRun(db: SpectorDb, m: Actor, c: NewCheckRun): Promise<void> {
  await db.asMember(m.userId, (q) =>
    q.query(
      `insert into public.verification_runs (workspace_id, task, spector_model, status, document_name, run_ref, mode, pasted, started_at)
       values ($1, 'cite_check', 'auto', 'running', $2, $3, $4, $5, $6)
       on conflict (run_ref) do nothing`,
      [m.firmId, c.documentName, c.runRef, c.mode, c.pasted, c.startedAt],
    ),
  );
}

/** One check, or null: no such run, or one the actor can't read (the two are the same). */
export async function getCheckRun(db: SpectorDb, a: CheckActor, runRef: string): Promise<CheckRunRow | null> {
  const r = await as(db, a, (q) =>
    q.query<RawRow>(`${SELECT} where ${CITE_CHECK} and r.run_ref = $1 and ($2::uuid is null or r.workspace_id = $2::uuid)`, [
      runRef,
      firmOf(a),
    ]),
  );
  return r.rows[0] ? toRow(r.rows[0]) : null;
}

/** Newest first, only what the actor may read. */
export async function listCheckRuns(db: SpectorDb, a: CheckActor, limit: number): Promise<CheckRunRow[]> {
  const r = await as(db, a, (q) =>
    q.query<RawRow>(
      `${SELECT} where ${CITE_CHECK} and ($1::uuid is null or r.workspace_id = $1::uuid)
       order by r.started_at desc, r.id desc limit $2`,
      [firmOf(a), Math.max(1, Math.min(500, Math.floor(limit)))],
    ),
  );
  return r.rows.map(toRow);
}

/**
 * Records how a check ended: a real result replaces a running or gone row; a gone settlement replaces only a
 * running one (the rule lives in the WHERE clause). True when the row changed.
 */
export async function settleCheckRun(db: SpectorDb, a: CheckActor, runRef: string, s: CheckRunSettlement): Promise<boolean> {
  const summary = JSON.stringify({ counts: s.counts, line: s.summary });
  const r = await as(db, a, (q) =>
    s.gone
      ? q.query(
          `update public.verification_runs set status = 'failed', completed_at = null, summary = $2
           where run_ref = $1 and task = 'cite_check' and status in ('queued', 'running')`,
          [runRef, summary],
        )
      : q.query(
          `update public.verification_runs set status = $2::public.run_status, completed_at = $3, summary = $4
           where run_ref = $1 and task = 'cite_check'
             and (status in ('queued', 'running') or (status = 'failed' and completed_at is null))`,
          [runRef, STATUS[s.state], s.finishedAt, summary],
        ),
  );
  return (r.affectedRows ?? 0) > 0;
}

/** Removes a check's row. As a member, only one they ran (row-level security). True when a row went. */
export async function deleteCheckRun(db: SpectorDb, a: CheckActor, runRef: string): Promise<boolean> {
  const r = await as(db, a, (q) => q.query(`delete from public.verification_runs where run_ref = $1 and task = 'cite_check'`, [runRef]));
  return (r.affectedRows ?? 0) > 0;
}

/** Run ids of checks that ended before `iso` (a gone one by its start). The server reads any owner's. */
export async function listCheckRunsEndedBefore(db: SpectorDb, a: CheckActor, isoTime: string): Promise<string[]> {
  const r = await as(db, a, (q) =>
    q.query<{ id: string }>(
      `select r.run_ref as id from public.verification_runs r
       where ${CITE_CHECK} and r.status not in ('queued', 'running') and coalesce(r.completed_at, r.started_at) < $1
       order by r.started_at`,
      [isoTime],
    ),
  );
  return r.rows.map((x) => x.id);
}

/** Run ids of checks still marked running that started before `iso`. The server reads any owner's. */
export async function listCheckRunsRunningBefore(db: SpectorDb, a: CheckActor, isoTime: string): Promise<string[]> {
  const r = await as(db, a, (q) =>
    q.query<{ id: string }>(
      `select r.run_ref as id from public.verification_runs r
       where ${CITE_CHECK} and r.status in ('queued', 'running') and r.started_at < $1
       order by r.started_at`,
      [isoTime],
    ),
  );
  return r.rows.map((x) => x.id);
}

/**
 * Whether any firm row holds run id `runRef`, whoever owns it: a yes or no only, read as the server. A
 * server-side read that never reaches a response (Decision 6 keeps `"server"` for retention; this boolean is
 * the one other use, and it can only make a delete keep run data, never reveal or change a row). Used
 * only so that deleting or purging a local copy of a run never removes run data a firm row now owns.
 */
export async function checkRunExists(db: SpectorDb, runRef: string): Promise<boolean> {
  const r = await db.asServer((q) => q.query("select 1 from public.verification_runs where run_ref = $1", [runRef]));
  return r.rows.length > 0;
}

/**
 * Files the member's check to a matter, or moves it to another (a database trigger writes `check_filed`, and
 * `check_unfiled` on the old matter's trail). `not_found`: no check by that id the member can read, or no
 * matter by that id they can read (a walled matter answers exactly like a missing one). `not_allowed`: a
 * check they can read but didn't run. `view_only`: either matter was shared with them to look at. Filing to
 * the matter it is already on changes nothing.
 */
export async function fileCheck(db: SpectorDb, m: Actor, runRef: string, matterId: string): Promise<"ok" | "not_found" | "not_allowed" | "view_only"> {
  if (!isUuid(matterId)) return "not_found";
  const filing = db.asMember(m.userId, async (q) => {
    const run = (
      await q.query<{ id: string; mine: boolean; matterId: string | null }>(
        `select id::text as id, created_by = $3 as mine, matter_id::text as "matterId" from public.verification_runs
         where run_ref = $1 and workspace_id = $2 and task = 'cite_check'`,
        [runRef, m.firmId, m.userId],
      )
    ).rows[0];
    if (!run) return "not_found" as const;
    const matter = await q.query(`select 1 from public.matters where id = $1 and workspace_id = $2`, [matterId, m.firmId]);
    if (matter.rows.length === 0) return "not_found" as const;
    if (!run.mine) return "not_allowed" as const;
    if (run.matterId === matterId) return "ok" as const;
    await q.query(`update public.verification_runs set matter_id = $1 where id = $2`, [matterId, run.id]);
    return "ok" as const;
  });
  return filing.catch((err: unknown) => {
    if (isViewOnly(err)) return "view_only" as const;
    throw err;
  });
}

/** The checks filed to a matter, newest first. Empty when the member can't read the matter. */
export async function listMatterChecks(db: SpectorDb, m: Actor, matterId: string, limit = 200): Promise<CheckRunRow[]> {
  if (!isUuid(matterId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<RawRow>(
      `${SELECT} where ${CITE_CHECK} and r.matter_id = $1 and r.workspace_id = $2
       order by r.started_at desc, r.id desc limit $3`,
      [matterId, m.firmId, Math.max(1, Math.min(500, Math.floor(limit)))],
    ),
  );
  return r.rows.map(toRow);
}

/**
 * Imports local history into the firm, once per `name` (recorded in `spector_local.imports`, in the same
 * transaction): each row unfiled, under the member who ran it, or the firm's owner when it has no owner. A
 * row whose owner isn't in the firm is skipped; a run already in the firm is kept as it is. Answers the run
 * ids imported; empty when this import was already done.
 */
export async function importLocalCheckRuns(db: SpectorDb, firmId: string, name: string, rows: LocalCheckRun[]): Promise<string[]> {
  return db.asServer(async (q) => {
    const first = await q.query(`insert into spector_local.imports (name) values ($1) on conflict do nothing returning name`, [name]);
    if (first.rows.length === 0) return [];
    const members = new Set(
      (await q.query<{ id: string }>(`select user_id::text as id from public.workspace_members where workspace_id = $1`, [firmId])).rows.map(
        (x) => x.id,
      ),
    );
    const owner = (
      await q.query<{ id: string }>(
        `select user_id::text as id from public.workspace_members where workspace_id = $1 and role = 'owner' order by created_at, user_id limit 1`,
        [firmId],
      )
    ).rows[0]?.id;
    const imported: string[] = [];
    for (const row of rows) {
      const by = row.ownerId === null ? owner : members.has(row.ownerId) ? row.ownerId : undefined;
      if (!by) continue;
      const status = row.state === "running" ? "running" : STATUS[row.state];
      const summary = row.counts === null ? null : JSON.stringify({ counts: row.counts, line: row.summary ?? "" });
      const r = await q.query(
        `insert into public.verification_runs
           (workspace_id, task, spector_model, status, document_name, run_ref, mode, pasted, started_at, completed_at, summary, created_by)
         values ($1, 'cite_check', 'auto', $2::public.run_status, $3, $4, $5, $6, $7, $8, $9, $10)
         on conflict (run_ref) do nothing`,
        [firmId, status, row.documentName, row.runRef, row.mode, row.pasted, row.startedAt, row.finishedAt, summary, by],
      );
      if ((r.affectedRows ?? 0) > 0) imported.push(row.runRef);
    }
    return imported;
  });
}
