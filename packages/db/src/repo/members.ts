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

/**
 * Local testing only: the people who signed up on this computer (S2), each at their own firm, newest first. The local
 * "Sign in as" lists them after the seeded firm so they can come back. Server lookup (no session yet).
 */
export async function listLocalSignUps(db: SpectorDb): Promise<MemberRow[]> {
  const r = await db.asServer((q) =>
    q.query<MemberRow>(`${MEMBER_SELECT} where m.workspace_id <> $1 and m.user_id <> all($2::uuid[]) order by m.created_at desc limit 20`, [
      SEED.firmId,
      SEED_PEOPLE.map((p) => p.userId),
    ]),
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

/**
 * The firms a signed-in person belongs to, oldest membership first (the app signs them in to the first). Server
 * lookup by their auth user id; empty when they belong to none.
 */
export async function firmsOf(db: SpectorDb, userId: string): Promise<MemberRow[]> {
  const r = await db.asServer((q) => q.query<MemberRow>(`${MEMBER_SELECT} where m.user_id = $1::uuid order by m.created_at, w.id`, [userId]));
  return r.rows;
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

/** A person at the firm as another member sees them: no email. */
export interface FirmPerson {
  userId: string;
  name: string;
  role: FirmRole;
}

/** The firm's people, by name, read as the member (the roster policy decides). Empty outside their firm. */
export async function listFirmPeople(db: SpectorDb, m: { userId: string; firmId: string }): Promise<FirmPerson[]> {
  const r = await db.asMember(m.userId, (q) =>
    q.query<FirmPerson>(
      `select m.user_id::text as "userId", coalesce(p.display_name, '') as name,
              case when m.role = 'member' then 'staff' else m.role::text end as role
       from public.workspace_members m
       left join public.profiles p on p.id = m.user_id
       where m.workspace_id = $1
       order by lower(coalesce(p.display_name, '')), m.user_id`,
      [m.firmId],
    ),
  );
  return r.rows;
}
