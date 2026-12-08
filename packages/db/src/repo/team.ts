import type { SpectorDb } from "../types";
import { pgMessage, type Actor } from "./errors";

/** Every role a firm membership can hold (`public.member_role`). `member` is the original role; it reads as Member. */
export const MEMBER_ROLES = ["owner", "admin", "member", "attorney", "paralegal", "staff", "billing"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** The roles an invite or a role change offers (the original `member` role is kept for people who have it). */
export const ASSIGNABLE_ROLES = ["owner", "admin", "attorney", "paralegal", "staff", "billing"] as const satisfies readonly MemberRole[];

/** A person on the firm's team, as owners and admins manage it. */
export interface TeamMember {
  userId: string;
  role: MemberRole;
  name: string;
  email: string;
  title: string | null;
  /** Invited and not signed in since (shown only to owners and admins, with the email typed and no name). */
  invited: boolean;
  addedAt: string;
}

/** The database's refusals, as the app shows them (supabase/migrations/20261210000000_team_invites.sql). */
export const TEAM_COPY = {
  lastOwner: "A firm needs at least one owner.",
  ownRole: "You can't change your own role.",
  self: "You can't remove yourself.",
  notInFirm: "They aren't in the firm.",
  alreadyInFirm: "They are already in the firm.",
  joined: "They have already joined.",
} as const;

/** The refusal's own sentence when it is one of the team rules' (they're written for people), else null. */
export function teamRefusal(err: unknown): string | null {
  const message = pgMessage(err);
  if (message.includes(TEAM_COPY.lastOwner)) return TEAM_COPY.lastOwner;
  if (message.includes(TEAM_COPY.alreadyInFirm)) return TEAM_COPY.alreadyInFirm;
  if (/^(Only owners and admins|You can't|They aren't|They have already joined)/.test(message)) return message;
  return null;
}

/** The firm's people, and for owners and admins its invites, read as the member (empty for anyone not at the firm). */
export async function listTeam(db: SpectorDb, actor: Actor): Promise<TeamMember[]> {
  const r = await db.asMember(actor.userId, (q) =>
    q.query<TeamMember>(
      `select user_id::text as "userId", role::text as role, name, email, title, invited, added_at as "addedAt"
       from public.firm_team($1::uuid)`,
      [actor.firmId],
    ),
  );
  return r.rows.map((m) => ({ ...m, addedAt: new Date(m.addedAt).toISOString() }));
}

/**
 * Invites an account to the firm: one Supabase Auth has just made with its invite, or one that already existed.
 * Either way they join when they next sign in.
 */
export async function inviteTeamMember(db: SpectorDb, actor: Actor, person: { userId: string; role: MemberRole }): Promise<void> {
  await db.asMember(actor.userId, (q) =>
    q.query("select public.invite_firm_member($1::uuid, $2::uuid, $3::public.member_role)", [actor.firmId, person.userId, person.role]),
  );
}

export async function changeTeamRole(db: SpectorDb, actor: Actor, userId: string, role: MemberRole): Promise<void> {
  await db.asMember(actor.userId, (q) =>
    q.query("select public.change_member_role($1::uuid, $2::uuid, $3::public.member_role)", [actor.firmId, userId, role]),
  );
}

export async function removeTeamMember(db: SpectorDb, actor: Actor, userId: string): Promise<void> {
  await db.asMember(actor.userId, (q) => q.query("select public.remove_firm_member($1::uuid, $2::uuid)", [actor.firmId, userId]));
}

/** Cancels an invite. `deleteAccount`: the account never signed in and is in no firm, so it may go too (`deleteUnusedAccount`). */
export async function cancelTeamInvite(db: SpectorDb, actor: Actor, userId: string): Promise<{ deleteAccount: boolean }> {
  const r = await db.asMember(actor.userId, (q) =>
    q.query<{ ok: boolean }>("select public.cancel_member_invite($1::uuid, $2::uuid) as ok", [actor.firmId, userId]),
  );
  return { deleteAccount: r.rows[0]?.ok === true };
}

/** Logs an invite sent again (after Supabase Auth sent it). */
export async function noteInviteResent(db: SpectorDb, actor: Actor, userId: string): Promise<void> {
  await db.asMember(actor.userId, (q) => q.query("select public.note_member_invite_resent($1::uuid, $2::uuid)", [actor.firmId, userId]));
}

/**
 * Deletes an account made for an invite and nothing else, with `remove` (Supabase Auth's delete). It is checked
 * again under the account's lock, held while `remove` runs, so an invite from another firm made meanwhile either
 * waits and then fails (the account is gone) or comes first and keeps the account. True when it was removed.
 */
export async function deleteUnusedAccount(db: SpectorDb, userId: string, remove: (userId: string) => Promise<boolean>): Promise<boolean> {
  return db.asServer(async (q) => {
    await q.query("select private.lock_account($1::uuid)", [userId]);
    const r = await q.query<{ unused: boolean }>("select private.unused_account($1::uuid) as unused", [userId]);
    return r.rows[0]?.unused === true ? remove(userId) : false;
  });
}

/**
 * The account with this email (any case), and whether it is already at the firm or invited to it. Server lookup:
 * the invite step uses it only after the inviter is known to manage the firm, and answers the same whether or not
 * an account was found.
 */
export async function findAccount(db: SpectorDb, firmId: string, email: string): Promise<{ userId: string; inFirm: boolean } | null> {
  const r = await db.asServer((q) =>
    q.query<{ userId: string; inFirm: boolean }>(
      `select u.id::text as "userId",
              (exists (select 1 from public.workspace_members m where m.workspace_id = $1::uuid and m.user_id = u.id)
               or exists (select 1 from public.member_invites i where i.workspace_id = $1::uuid and i.user_id = u.id)) as "inFirm"
       from auth.users u where lower(u.email) = lower($2) order by u.id limit 1`,
      [firmId, email.trim()],
    ),
  );
  return r.rows[0] ?? null;
}
