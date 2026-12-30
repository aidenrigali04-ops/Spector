import type { SpectorDb } from "../types";
import { isUuid } from "./clients";
import type { Actor } from "./errors";

export type AuditAction =
  | "signed_in"
  | "signed_out"
  | "client_created"
  | "matter_created"
  | "matter_access_changed"
  | "matter_team_added"
  | "matter_team_removed"
  | "matter_team_role_changed"
  | "check_filed"
  | "check_unfiled"
  | "matter_fact_added"
  | "matter_fact_changed"
  | "matter_fact_removed"
  | "fact.classified"
  | "fact.retired"
  | "fact.restored"
  | "fact.sourced"
  | "fact.unsourced"
  | "matter.hold_placed"
  | "matter.hold_released"
  | "messages.exported"
  | "message.deleted";

export interface ActivityRow {
  id: string;
  action: AuditAction;
  /** ISO time. */
  at: string;
  actorName: string;
  /** The person added or removed, when there is one and the reader can still see them. */
  subjectName: string | null;
  detail: Record<string, unknown>;
}

/** A matter's trail, newest first. Empty when the person can't read the matter. */
export async function listActivity(db: SpectorDb, m: Actor, matterId: string, limit = 50): Promise<ActivityRow[]> {
  if (!isUuid(matterId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<{ id: string; action: AuditAction; at: Date | string; actorName: string | null; subjectName: string | null; detail: Record<string, unknown> }>(
      `select a.id::text as id, a.action, a.at, pa.display_name as "actorName", ps.display_name as "subjectName", a.detail
       from public.audit_events a
       left join public.profiles pa on pa.id = a.actor_id
       left join public.profiles ps on ps.id = a.subject_user_id
       where a.matter_id = $1 and a.workspace_id = $2
       order by a.at desc, a.id desc
       limit $3`,
      [matterId, m.firmId, Math.max(1, Math.min(500, Math.floor(limit)))],
    ),
  );
  return r.rows.map((row) => ({
    ...row,
    at: new Date(row.at).toISOString(),
    actorName: row.actorName ?? "",
  }));
}
