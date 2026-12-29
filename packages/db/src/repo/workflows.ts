import type { DecisionOutcome, ProposalItem, ProposalView, WorkflowRunView } from "@spector/core";
import type { Queryable, SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isViewOnly, pgCode, type Actor } from "./errors";

/**
 * Review once, commit once (F track, slice 2). Every write is one database function, which checks access as
 * row-level security would and answers null for a client, matter or proposal the member cannot see: these
 * functions pass that on as `not_found`, the same as for one that does not exist.
 */
export type RunCreated = { status: "ok"; id: string } | { status: "not_found" } | { status: "invalid" } | { status: "view_only" };
export type ProposalEdited = { status: "ok"; revision: number } | { status: "not_found" } | { status: "stale" } | { status: "invalid" } | { status: "view_only" };
export type ProposalDecided =
  | { status: "ok"; result: DecisionOutcome }
  | { status: "not_found" }
  | { status: "stale" }
  | { status: "forbidden" }
  | { status: "invalid" }
  | { status: "view_only" };

const INVALID = new Set(["23514", "22P02", "23502"]);

export async function createWorkflowRun(
  db: SpectorDb,
  m: Actor,
  run: { clientId?: string; matterId?: string; title: string; items: ProposalItem[]; origin?: "person" | "fixture" },
): Promise<RunCreated> {
  if ((run.clientId && !isUuid(run.clientId)) || (run.matterId && !isUuid(run.matterId))) return { status: "not_found" };
  try {
    const id = await db.asMember(m.userId, async (q) => {
      const r = await q.query<{ id: string | null }>(`select public.workflow_run_create($1, $2, $3, $4::jsonb, $5)::text as id`, [
        run.clientId ?? null,
        run.matterId ?? null,
        run.title,
        JSON.stringify(run.items),
        run.origin ?? "person",
      ]);
      const made = r.rows[0]?.id ?? null;
      // The function finds the client or matter whatever firm it is in; the actor's firm is the one that counts.
      if (made && !(await q.query(`select 1 from public.workflow_runs where id = $1 and workspace_id = $2`, [made, m.firmId])).rows.length) throw new WrongFirm();
      return made;
    });
    return id ? { status: "ok", id } : { status: "not_found" };
  } catch (err) {
    if (err instanceof WrongFirm) return { status: "not_found" };
    if (isViewOnly(err)) return { status: "view_only" };
    if (INVALID.has(pgCode(err) ?? "")) return { status: "invalid" };
    throw err;
  }
}
class WrongFirm extends Error {}

/** A run with its proposals, in order, as the member may see them; null when they may not (or it isn't there). */
export async function getWorkflowRun(db: SpectorDb, m: Actor, id: string): Promise<WorkflowRunView | null> {
  if (!isUuid(id)) return null;
  return db.asMember(m.userId, (q) => getWorkflowRunIn(q, m, id));
}

export async function getWorkflowRunIn(q: Queryable, m: Actor, id: string): Promise<WorkflowRunView | null> {
  if (!isUuid(id)) return null;
  const name = (expr: string) => `(select pf.display_name from public.profiles pf where pf.id = ${expr})`;
  const stamp = (expr: string) => `to_char(${expr} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
  const run = (
    await q.query<Omit<WorkflowRunView, "proposals">>(
      `select r.id::text as id, r.title, r.client_id::text as "clientId", c.name as "clientName", r.matter_id::text as "matterId",
              x.name as "matterName", ${name("r.created_by")} as "createdBy", ${stamp("r.created_at")} as "createdAt",
              case when r.matter_id is null then private.views_client_only(r.client_id) else private.views_matter_only(r.matter_id) end as "viewOnly"
       from public.workflow_runs r
       join public.clients c on c.id = r.client_id
       left join public.matters x on x.id = r.matter_id
       where r.id = $1 and r.workspace_id = $2`,
      [id, m.firmId],
    )
  ).rows[0];
  if (!run) return null;
  const proposals = (
    await q.query<ProposalView>(
      `select p.id::text as id, p.kind, p.status, p.revision, p.required_role as "requiredRole",
              private.workflow_role_ok(p.workspace_id, p.required_role) and not $3::boolean as "canApprove",
              now.payload, case when p.revision > 1 then first.payload end as "firstProposed", now.sources,
              case when p.kind = 'task.create' and (now.payload ->> 'assigneeId') ~ '^[0-9a-fA-F-]{36}$'
                   then ${name("(now.payload ->> 'assigneeId')::uuid")} end as "ownerName",
              p.failure,
              case when rc.id is not null then jsonb_build_object('id', rc.id, 'resultKind', rc.result_kind, 'resultId', rc.result_id, 'revision', rc.revision) end as receipt,
              ${name("d.decided_by")} as "decidedBy", ${stamp("d.decided_at")} as "decidedAt"
       from public.workflow_proposals p
       join public.workflow_proposal_revisions now on now.proposal_id = p.id and now.revision = p.revision
       join public.workflow_proposal_revisions first on first.proposal_id = p.id and first.revision = 1
       left join public.workflow_decisions d on d.proposal_id = p.id and d.revision = p.revision
       left join public.workflow_receipts rc on rc.proposal_id = p.id
       where p.run_id = $1 and p.workspace_id = $2
       order by p.position`,
      [id, m.firmId, run.viewOnly],
    )
  ).rows;
  return { ...run, proposals };
}

/** The kind of a proposal the member can see, to check an edit's payload against; null otherwise. */
export async function workflowProposalKind(db: SpectorDb, m: Actor, id: string): Promise<ProposalView["kind"] | null> {
  if (!isUuid(id)) return null;
  return db.asMember(m.userId, async (q) => {
    const r = await q.query<{ kind: ProposalView["kind"] }>(`select kind from public.workflow_proposals where id = $1 and workspace_id = $2`, [id, m.firmId]);
    return r.rows[0]?.kind ?? null;
  });
}

const mine = (q: Queryable, m: Actor, id: string) => q.query(`select 1 from public.workflow_proposals where id = $1 and workspace_id = $2`, [id, m.firmId]);

/** Writes a new revision; whatever was decided on the old one no longer counts. */
export async function editWorkflowProposal(db: SpectorDb, m: Actor, id: string, revision: number, payload: Record<string, unknown>): Promise<ProposalEdited> {
  if (!isUuid(id)) return { status: "not_found" };
  try {
    const next = await db.asMember(m.userId, async (q) => {
      if (!(await mine(q, m, id)).rows.length) return null;
      const r = await q.query<{ revision: number | null }>(`select public.workflow_proposal_edit($1, $2, $3::jsonb) as revision`, [id, revision, JSON.stringify(payload)]);
      return r.rows[0]?.revision ?? null;
    });
    return next === null ? { status: "not_found" } : { status: "ok", revision: next };
  } catch (err) {
    const code = pgCode(err) ?? "";
    if (code === "SP409") return { status: "stale" };
    if (isViewOnly(err)) return { status: "view_only" };
    if (INVALID.has(code)) return { status: "invalid" };
    throw err;
  }
}

/**
 * Decides one revision. The request carries no content: the change is rebuilt from the stored revision, inside
 * the one transaction that also writes the decision, the receipt, the audit line and the outbox row.
 */
export async function decideWorkflowProposal(
  db: SpectorDb,
  m: Actor,
  id: string,
  ask: { revision: number; requestId: string; decision: "approve" | "skip" },
): Promise<ProposalDecided> {
  if (!isUuid(id) || !isUuid(ask.requestId)) return { status: "not_found" };
  try {
    const result = await db.asMember(m.userId, async (q) => {
      if (!(await mine(q, m, id)).rows.length) return null;
      const r = await q.query<{ result: DecisionOutcome | null }>(`select public.workflow_decide($1, $2, $3, $4) as result`, [id, ask.revision, ask.requestId, ask.decision]);
      return r.rows[0]?.result ?? null;
    });
    return result === null ? { status: "not_found" } : { status: "ok", result };
  } catch (err) {
    const code = pgCode(err) ?? "";
    // 23505: the same request id landing on two proposals at once.
    if (code === "SP409" || code === "23505") return { status: "stale" };
    if (code === "SP403") return { status: "forbidden" };
    if (isViewOnly(err)) return { status: "view_only" };
    if (INVALID.has(code)) return { status: "invalid" };
    throw err;
  }
}
