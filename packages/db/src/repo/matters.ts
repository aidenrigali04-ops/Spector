import type { FirmRole, Queryable, SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isLastLead, isRlsRefusal, pgCode, type Actor } from "./errors";

export type MatterAccess = "open" | "team" | "walled";
export type MatterTeamRole = "lead" | "member";

export interface MatterRow {
  id: string;
  name: string;
  clientId: string;
  clientName: string;
  access: MatterAccess;
  /** The lead attorney by name, who may not be on the team. */
  leadId: string | null;
  teamSize: number;
}

export interface MatterTeamMember {
  userId: string;
  name: string;
  role: FirmRole;
  teamRole: MatterTeamRole;
}

export interface MatterDetail extends MatterRow {
  team: MatterTeamMember[];
  /** The person can change the team and the access level. */
  canManage: boolean;
}

export type TeamChange = "ok" | "not_allowed" | "last_lead";

const MATTER_SELECT = `
  select x.id::text as id, x.name, x.client_id::text as "clientId", c.name as "clientName", x.access::text as access, x.lead_id::text as "leadId",
         (select count(*) from public.matter_team t where t.matter_id = x.id)::int as "teamSize"
  from public.matters x
  join public.clients c on c.id = x.client_id`;

/** The firm's matters the person can read, by name; optionally one client's. */
export async function listMatters(db: SpectorDb, m: Actor, opts: { clientId?: string } = {}): Promise<MatterRow[]> {
  if (opts.clientId !== undefined && !isUuid(opts.clientId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<MatterRow>(
      `${MATTER_SELECT} where x.workspace_id = $1 and ($2::uuid is null or x.client_id = $2::uuid) order by lower(x.name), x.id`,
      [m.firmId, opts.clientId ?? null],
    ),
  );
  return r.rows;
}

/** A matter as it is picked by name or number: enough to tell two apart. */
export interface MatterName {
  id: string;
  name: string;
  number: string | null;
  clientName: string;
  status: string;
  practiceArea: string | null;
  jurisdiction: string | null;
}

/**
 * The matters the person can read, most recently opened first, for picking one by name or number. Read through
 * the matter index as the member, so a walled or deleted matter is not there, the same as on the Matters page.
 */
export async function listMatterNames(db: SpectorDb, m: Actor, limit = 200): Promise<MatterName[]> {
  const r = await db.asMember(m.userId, (q) =>
    q.query<MatterName>(
      `select x.id::text as id, x.name, x.number, x.client_name as "clientName", x.status::text as status,
              x.practice_area as "practiceArea", x.jurisdiction
       from public.matter_index x
       where x.workspace_id = $1
       order by x.opened_on desc nulls last, x.sort_name, x.id
       limit $2`,
      [m.firmId, Math.max(1, Math.min(limit, 500))],
    ),
  );
  return r.rows;
}

async function readTeam(q: Queryable, matterId: string): Promise<MatterTeamMember[]> {
  const r = await q.query<MatterTeamMember>(
    `select t.user_id::text as "userId", coalesce(p.display_name, '') as name,
            case when wm.role = 'member' then 'staff' else wm.role::text end as role, t.role::text as "teamRole"
     from public.matter_team t
     join public.workspace_members wm on wm.workspace_id = t.workspace_id and wm.user_id = t.user_id
     left join public.profiles p on p.id = t.user_id
     where t.matter_id = $1
     order by t.role, lower(coalesce(p.display_name, '')), t.user_id`,
    [matterId],
  );
  return r.rows;
}

/** One matter with its team, or null when it doesn't exist or the person can't read it (the same answer). */
export async function getMatter(db: SpectorDb, m: Actor, id: string): Promise<MatterDetail | null> {
  if (!isUuid(id)) return null;
  return db.asMember(m.userId, async (q) => {
    const row = (await q.query<MatterRow>(`${MATTER_SELECT} where x.id = $1 and x.workspace_id = $2`, [id, m.firmId])).rows[0];
    if (!row) return null;
    const manage = await q.query<{ ok: boolean }>("select private.can_manage_matter($1) as ok", [id]);
    return { ...row, team: await readTeam(q, id), canManage: manage.rows[0]?.ok === true };
  });
}

/** Creates a matter for a client the person can see; they become its lead. Owners, admins and attorneys only. */
export async function createMatter(
  db: SpectorDb,
  m: Actor,
  input: { name: string; clientId: string; access: MatterAccess },
): Promise<{ id: string } | { error: "not_allowed" | "no_client" }> {
  if (!isUuid(input.clientId)) return { error: "no_client" };
  const id = crypto.randomUUID();
  try {
    return await db.asMember(m.userId, async (q) => {
      const client = await q.query("select 1 from public.clients where id = $1 and workspace_id = $2", [input.clientId, m.firmId]);
      if (client.rows.length === 0) return { error: "no_client" as const };
      // No RETURNING: the creator's team row, which makes the matter readable, exists only after the insert.
      await q.query(
        "insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, $4, $5, $6)",
        [id, m.firmId, input.clientId, input.name.trim(), input.access, m.userId],
      );
      return { id };
    });
  } catch (err) {
    if (isRlsRefusal(err)) return { error: "not_allowed" };
    throw err;
  }
}

async function canManage(q: Queryable, matterId: string): Promise<boolean> {
  const r = await q.query<{ ok: boolean }>("select private.can_manage_matter($1) as ok", [matterId]);
  return r.rows[0]?.ok === true;
}

/** Runs a team or access change when the person may manage the matter, mapping refusals to answers. */
async function managed(
  db: SpectorDb,
  m: Actor,
  matterId: string,
  change: (q: Queryable) => Promise<TeamChange | void>,
): Promise<TeamChange> {
  if (!isUuid(matterId)) return "not_allowed";
  try {
    return await db.asMember(m.userId, async (q) => {
      if (!(await canManage(q, matterId))) return "not_allowed";
      return (await change(q)) ?? "ok";
    });
  } catch (err) {
    if (isLastLead(err)) return "last_lead";
    // Not a firm member (check_violation), or refused by a policy.
    if (isRlsRefusal(err) || pgCode(err) === "23514") return "not_allowed";
    throw err;
  }
}

/** Changes who can see the matter. The change and its from and to are written to the audit log. */
export function setMatterAccess(db: SpectorDb, m: Actor, matterId: string, access: MatterAccess): Promise<TeamChange> {
  return managed(db, m, matterId, async (q) => {
    await q.query("update public.matters set access = $2 where id = $1", [matterId, access]);
  });
}

/** Adds a firm member to the team, or changes their team role. Demoting the last lead is refused. */
export function addToTeam(
  db: SpectorDb,
  m: Actor,
  matterId: string,
  userId: string,
  teamRole: MatterTeamRole = "member",
): Promise<TeamChange> {
  if (!isUuid(userId)) return Promise.resolve("not_allowed");
  return managed(db, m, matterId, async (q) => {
    await q.query(
      `insert into public.matter_team (matter_id, user_id, role, added_by) values ($1, $2, $3, $4)
       on conflict (matter_id, user_id) do update set role = excluded.role`,
      [matterId, userId, teamRole, m.userId],
    );
  });
}

/** Takes someone off the team. Removing the last lead is refused. */
export function removeFromTeam(db: SpectorDb, m: Actor, matterId: string, userId: string): Promise<TeamChange> {
  if (!isUuid(userId)) return Promise.resolve("not_allowed");
  return managed(db, m, matterId, async (q) => {
    const r = await q.query("delete from public.matter_team where matter_id = $1 and user_id = $2 returning user_id", [matterId, userId]);
    if (r.rows.length === 0) return "not_allowed";
  });
}
