import { SEED, SEED_PEOPLE } from "../seed";
import type { FirmRole, SpectorDb } from "../types";

/** A person at a firm, as the app shows them. */
export interface MemberRow {
  userId: string;
  firmId: string;
  firmName: string;
  name: string;
  email: string;
  role: FirmRole;
}

// The original 'member' role predates firm roles; it reads as staff.
const MEMBER_SELECT = `
  select m.user_id::text as "userId", w.id::text as "firmId", w.name as "firmName",
         coalesce(p.display_name, u.email, '') as name, coalesce(u.email, '') as email,
         case when m.role = 'member' then 'staff' else m.role::text end as role
  from public.workspace_members m
  join public.workspaces w on w.id = m.workspace_id and w.kind = 'org'
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id`;

/** The seeded people still at the seeded firm, in sign-in order. Server lookup (no session yet). */
export async function listSeedMembers(db: SpectorDb): Promise<MemberRow[]> {
  const ids = SEED_PEOPLE.map((p) => p.userId);
  const r = await db.asServer((q) =>
    q.query<MemberRow>(
      `${MEMBER_SELECT} where m.workspace_id = $1 and m.user_id = any($2::uuid[]) order by array_position($2::uuid[], m.user_id)`,
      [SEED.firmId, ids],
    ),
  );
  return r.rows;
}

/** The person as a member of the firm, or null when they are not (or no longer) one. Server lookup. */
export async function memberOf(db: SpectorDb, userId: string, firmId: string): Promise<MemberRow | null> {
  const r = await db.asServer((q) =>
    q.query<MemberRow>(`${MEMBER_SELECT} where m.user_id = $1::uuid and m.workspace_id = $2::uuid`, [userId, firmId]),
  );
  return r.rows[0] ?? null;
}

/** Writes `signed_in` or `signed_out` to the firm's audit log, as the member. */
export async function recordSession(
  db: SpectorDb,
  m: { userId: string; firmId: string },
  action: "signed_in" | "signed_out",
): Promise<void> {
  await db.asMember(m.userId, (q) =>
    q.query("insert into public.audit_events (workspace_id, actor_id, action) values ($1, $2, $3)", [m.firmId, m.userId, action]),
  );
}
