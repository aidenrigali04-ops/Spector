import type { SpectorDb } from "../types";
import { pgMessage, type Actor } from "./errors";

/*
 * Temporary coverage (O: Firm operations, slice 2; supabase/migrations/20261224003600_matter_cover.sql). A colleague
 * covers someone's named matters until a date. The database keeps every rule: who may grant, the window on every
 * read, a supervisor's approval of each task that moves, and how tasks settle when the cover ends. These read and
 * call it as the signed-in member.
 */

export const COVER_ACTIONS = ["tasks", "activity"] as const;
export type CoverAction = (typeof COVER_ACTIONS)[number];
export type CoverOnEnd = "return" | "keep";
export type CoverState = "scheduled" | "live" | "ended";

export interface CoverMatter {
  id: string;
  name: string;
  number: string;
}

export interface CoverMove {
  id: string;
  taskId: string;
  taskTitle: string | null;
  matterId: string;
  status: "pending" | "approved" | "declined" | "lapsed";
  outcome: "returned" | "kept_completed" | "kept" | "flagged" | null;
  flagReason: string | null;
  requestRevision: number;
  requestedBy: string;
  originalAssignee: string;
  reviewed: boolean;
}

export interface Cover {
  id: string;
  principalId: string;
  substituteId: string;
  grantedBy: string;
  actions: CoverAction[];
  onEnd: CoverOnEnd;
  note: string | null;
  startsAt: string;
  expiresAt: string;
  endedAt: string | null;
  state: CoverState;
  /** Only the matters the reader can read: a cover never names or counts one past a wall. */
  matters: CoverMatter[];
  moves: CoverMove[];
}

/** An open task of the principal's, on a matter of a live cover, that could move to the substitute. */
export interface MovableTask {
  coverId: string;
  taskId: string;
  title: string;
  matterId: string;
}

/** The sentences the database refuses with (written for people), else null. */
export function coverRefusal(err: unknown): string | null {
  const message = pgMessage(err);
  if (
    /^(Only |Someone can't|Both people|A cover |That (matter|cover|task|request|isn't)|Choose between|Tasks move|This cover|Your cover|The (task|cover)|A move is|"[^"]+" (is walled|isn't one))/.test(
      message,
    )
  ) {
    return message;
  }
  return null;
}

const iso = (v: string | Date | null): string | null => (v === null ? null : new Date(v).toISOString());

/**
 * The covers the member may see, newest first, after settling any that have ended (so a task that should have gone
 * back has gone back before anyone reads the list).
 */
export async function listCovers(db: SpectorDb, actor: Actor): Promise<Cover[]> {
  return db.asMember(actor.userId, async (q) => {
    await q.query("select public.settle_covers($1::uuid)", [actor.firmId]);
    const covers = await q.query<{
      id: string;
      principal_id: string;
      substitute_id: string;
      granted_by: string;
      actions: CoverAction[];
      on_end: CoverOnEnd;
      note: string | null;
      starts_at: string;
      expires_at: string;
      ended_at: string | null;
      state: CoverState;
    }>(
      `select id, principal_id, substitute_id, granted_by, actions, on_end, note, starts_at, expires_at, ended_at,
              case when ended_at is not null or expires_at <= now() then 'ended'
                   when starts_at > now() then 'scheduled' else 'live' end as state
       from public.covers where workspace_id = $1
       order by (ended_at is null and expires_at > now()) desc, expires_at desc
       limit 200`,
      [actor.firmId],
    );
    const ids = covers.rows.map((c) => c.id);
    if (ids.length === 0) return [];
    const matters = await q.query<{ cover_id: string; id: string; name: string; number: string }>(
      `select cm.cover_id, m.id, m.name, m.number
       from public.cover_matters cm join public.matters m on m.id = cm.matter_id
       where cm.cover_id = any ($1::uuid[]) order by m.name`,
      [ids],
    );
    const moves = await q.query<{
      cover_id: string;
      id: string;
      task_id: string;
      task_title: string | null;
      matter_id: string;
      status: CoverMove["status"];
      outcome: CoverMove["outcome"];
      flag_reason: string | null;
      request_revision: number;
      requested_by: string;
      original_assignee: string;
      reviewed: boolean;
    }>(
      `select mv.cover_id, mv.id, mv.task_id, t.title as task_title, mv.matter_id, mv.status, mv.outcome, mv.flag_reason,
              mv.request_revision, mv.requested_by, mv.original_assignee, mv.reviewed_at is not null as reviewed
       from public.cover_task_moves mv left join public.tasks t on t.id = mv.task_id
       where mv.cover_id = any ($1::uuid[]) order by mv.requested_at, mv.id`,
      [ids],
    );
    return covers.rows.map((c) => ({
      id: c.id,
      principalId: c.principal_id,
      substituteId: c.substitute_id,
      grantedBy: c.granted_by,
      actions: c.actions,
      onEnd: c.on_end,
      note: c.note,
      startsAt: iso(c.starts_at)!,
      expiresAt: iso(c.expires_at)!,
      endedAt: iso(c.ended_at),
      state: c.state,
      matters: matters.rows.filter((m) => m.cover_id === c.id).map(({ id, name, number }) => ({ id, name, number })),
      moves: moves.rows
        .filter((m) => m.cover_id === c.id)
        .map((m) => ({
          id: m.id,
          taskId: m.task_id,
          taskTitle: m.task_title,
          matterId: m.matter_id,
          status: m.status,
          outcome: m.outcome,
          flagReason: m.flag_reason,
          requestRevision: m.request_revision,
          requestedBy: m.requested_by,
          originalAssignee: m.original_assignee,
          reviewed: m.reviewed,
        })),
    }));
  });
}

/** The matters `principalId` could be covered on, as the member reads them: theirs, not walled, not deleted. */
export async function coverableMatters(db: SpectorDb, actor: Actor, principalId: string): Promise<CoverMatter[]> {
  const r = await db.asMember(actor.userId, (q) =>
    q.query<CoverMatter>(
      `select m.id, m.name, m.number from public.matters m
       where m.workspace_id = $1 and m.deleted_at is null and m.access <> 'walled' and m.status <> 'closed'
         and private.reads_matter_without_cover(m.id)
         and (m.lead_id = $2 or exists (select 1 from public.matter_team t where t.matter_id = m.id and t.user_id = $2))
       order by m.name limit 500`,
      [actor.firmId, principalId],
    ),
  );
  return r.rows;
}

/** The principal's open tasks on live covers' matters that haven't been asked for yet. */
export async function movableTasks(db: SpectorDb, actor: Actor): Promise<MovableTask[]> {
  const r = await db.asMember(actor.userId, (q) =>
    q.query<MovableTask>(
      `select c.id as "coverId", t.id as "taskId", t.title, t.matter_id as "matterId"
       from public.covers c
       join public.cover_matters cm on cm.cover_id = c.id
       join public.tasks t on t.matter_id = cm.matter_id and t.assignee_id = c.principal_id
       where c.workspace_id = $1 and c.ended_at is null and c.starts_at <= now() and now() < c.expires_at
         and 'tasks' = any (c.actions) and t.completed_at is null and t.deleted_at is null
         and not exists (select 1 from public.cover_task_moves mv where mv.task_id = t.id
                         and (mv.status = 'pending' or (mv.status = 'approved' and mv.outcome is null)))
       order by t.due_at nulls last, t.title limit 500`,
      [actor.firmId],
    ),
  );
  return r.rows;
}

export interface GrantCoverInput {
  principalId: string;
  substituteId: string;
  matterIds: string[];
  expiresAt: string;
  startsAt?: string | null;
  actions: CoverAction[];
  onEnd: CoverOnEnd;
  note?: string | null;
}

export async function grantCover(db: SpectorDb, actor: Actor, input: GrantCoverInput): Promise<string> {
  const r = await db.asMember(actor.userId, (q) =>
    q.query<{ id: string }>(
      "select public.grant_cover($1, $2, $3::uuid[], $4::timestamptz, $5::text[], $6::timestamptz, $7, $8) as id",
      [input.principalId, input.substituteId, input.matterIds, input.expiresAt, input.actions, input.startsAt ?? null, input.onEnd, input.note ?? null],
    ),
  );
  return r.rows[0]!.id;
}

/** Ends a cover now; returns how many moved tasks it settled. */
export async function endCover(db: SpectorDb, actor: Actor, coverId: string): Promise<number> {
  const r = await db.asMember(actor.userId, (q) => q.query<{ n: number }>("select public.end_cover($1) as n", [coverId]));
  return r.rows[0]!.n;
}

export async function requestCoverMove(db: SpectorDb, actor: Actor, coverId: string, taskId: string): Promise<string> {
  const r = await db.asMember(actor.userId, (q) => q.query<{ id: string }>("select public.request_cover_move($1, $2) as id", [coverId, taskId]));
  return r.rows[0]!.id;
}

/** A supervisor's decision on the request as they saw it (`revision`: the task's revision when it was asked for). */
export async function decideCoverMove(db: SpectorDb, actor: Actor, moveId: string, approve: boolean, revision: number): Promise<void> {
  await db.asMember(actor.userId, (q) => q.query("select public.decide_cover_move($1, $2, $3)", [moveId, approve, revision]));
}

export async function reviewCoverFlag(db: SpectorDb, actor: Actor, moveId: string): Promise<void> {
  await db.asMember(actor.userId, (q) => q.query("select public.review_cover_flag($1)", [moveId]));
}
