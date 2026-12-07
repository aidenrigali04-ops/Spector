import { PostgresSpendLedger } from "../src/stores/spend-ledger";
import { serverQueryable } from "../src/stores/server-queryable";
import type { FirmRole, SpectorDb } from "../src/types";

/**
 * What the owner's commands do to the firm database (scripts/owner.ts runs them from a terminal). Every change runs
 * as the server. Nothing here creates a firm from the web: there is no open sign-up.
 */

type Env = Record<string, string | undefined>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalEmail(raw: string | undefined): string {
  const email = raw?.trim().toLowerCase() ?? "";
  if (!EMAIL.test(email)) throw new Error("Give a valid email address.");
  return email;
}

/** Roles a member can be added with. A firm's owner is made only with the firm (`createFirm`). */
export const ADDABLE_ROLES = ["admin", "attorney", "paralegal", "staff"] as const satisfies readonly FirmRole[];
export type AddableRole = (typeof ADDABLE_ROLES)[number];

export function addableRole(raw: string | undefined): AddableRole {
  const role = raw?.trim().toLowerCase();
  if (!ADDABLE_ROLES.includes(role as AddableRole)) throw new Error(`The role must be one of: ${ADDABLE_ROLES.join(", ")}.`);
  return role as AddableRole;
}

/** Creates the sign-in account for an email (Supabase Auth's admin API in the command); returns its user id. */
export type CreateAuthUser = (email: string) => Promise<string>;

/** The user id for `email`: the existing account, or a new one made by `create`. */
export async function userIdFor(db: SpectorDb, email: string, create: CreateAuthUser): Promise<{ userId: string; created: boolean }> {
  const found = await db.asServer((q) =>
    q.query<{ id: string }>("select id::text as id from auth.users where lower(email) = $1 order by id limit 1", [email]),
  );
  const id = found.rows[0]?.id;
  if (id) return { userId: id, created: false };
  return { userId: await create(email), created: true };
}

/** Creates a firm with `ownerUserId` as its owner (the workspace trigger adds the owner). Returns the firm id. */
export async function createFirm(db: SpectorDb, name: string, ownerUserId: string): Promise<string> {
  const firmName = name.trim();
  if (firmName.length < 1 || firmName.length > 200) throw new Error("The firm name must be 1 to 200 characters.");
  const r = await db.asServer((q) =>
    q.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', $1, $2) returning id::text as id", [
      firmName,
      ownerUserId,
    ]),
  );
  return r.rows[0]!.id;
}

/** Adds `userId` to the firm with `role`. Refuses a firm that does not exist and a person already in it. */
export async function addMember(db: SpectorDb, firmId: string, userId: string, role: AddableRole): Promise<void> {
  await db.asServer(async (q) => {
    const firm = await q.query("select 1 from public.workspaces where id = $1::uuid and kind = 'org'", [firmId]);
    if (firm.rows.length === 0) throw new Error("No firm has that id.");
    const added = await q.query(
      `insert into public.workspace_members (workspace_id, user_id, role) values ($1::uuid, $2::uuid, $3::public.member_role)
       on conflict (workspace_id, user_id) do nothing`,
      [firmId, userId, role],
    );
    if ((added.affectedRows ?? 0) !== 1) throw new Error("That person is already in the firm.");
  });
}

/** The firm database's spend ledger, as the app opens it (scope "global"). */
export function spendLedgerOn(db: SpectorDb, env: Env): PostgresSpendLedger {
  const cap = Number(env.SPECTOR_SPEND_CAP_USD);
  return new PostgresSpendLedger(serverQueryable(db), {
    envCapUsd: Number.isFinite(cap) && cap > 0 ? cap : null,
    refuse: (_reason, detail) => new Error(detail),
  });
}

/** A positive number of dollars, from the command line. */
export function dollars(raw: string | undefined): number {
  const n = Number(raw);
  if (raw === undefined || !/^\d+(\.\d+)?$/.test(raw) || !(n > 0)) throw new Error("The cap must be a positive number of dollars.");
  return n;
}
