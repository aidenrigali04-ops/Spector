"use server";

import {
  addTeamMember,
  ASSIGNABLE_ROLES,
  cancelTeamInvite,
  changeTeamRole,
  findAccount,
  listTeam,
  noteInviteResent,
  removeTeamMember,
  teamRefusal,
  type MemberRole,
  type SpectorDb,
} from "@spector/db";
import { refresh } from "next/cache";
import { countInvite, countResend, normalEmail } from "@/lib/auth-limits";
import { firmDbFromEnv } from "@/lib/db";
import { supabaseAdmin, supabaseAuthOn } from "@/lib/supabase-auth";
import { administers, getViewer, type Viewer } from "@/server/viewer";
import { TEAM_ACTION_COPY as COPY } from "./team-copy";

/*
 * Team invites: owners and admins invite people, change roles, resend or cancel an invite, and remove people. The
 * database keeps the rules (20261210000000: who may, never your own role, a firm keeps an owner) and logs each
 * change; these actions add what needs Supabase Auth: the account and the Invite email, sent with the server's
 * secret key. An invite email carries no link: the person sets a password at /sign-in/password with an emailed code.
 */

export type TeamResult = { ok: true; message: string } | { ok: false; error: string; field?: "email" };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const refused = (error: string, field?: "email"): TeamResult => (field ? { ok: false, error, field } : { ok: false, error });

/** The signed-in owner or admin and the firm database, or why not. */
async function manager(): Promise<{ viewer: Viewer; db: SpectorDb } | { error: string }> {
  const viewer = await getViewer();
  if (!administers(viewer.role)) return { error: COPY.notAllowed };
  const db = await firmDbFromEnv();
  if (!db) return { error: COPY.unavailable };
  return { viewer, db };
}

const actorOf = (viewer: Viewer) => ({ userId: viewer.id, firmId: viewer.firm.id });

/** A refusal from the database as its sentence, or the action's own fallback (and the error logged). */
function failed(err: unknown, fallback: string): TeamResult {
  const sentence = teamRefusal(err);
  if (sentence) return refused(sentence);
  console.error("[spector] Team change failed", err);
  return refused(fallback);
}

function assignable(role: unknown, viewer: Viewer): role is MemberRole {
  return typeof role === "string" && (ASSIGNABLE_ROLES as readonly string[]).includes(role) && (role !== "owner" || viewer.role === "owner");
}

/**
 * Invites `email` to the firm as `role`. Someone with an account already is added without a new email ("added");
 * anyone else gets Supabase Auth's Invite email and is listed as invited until they first sign in. Nothing said
 * here tells whether an email has an account at another firm.
 */
export async function inviteMember(input: { email: string; role: string }): Promise<TeamResult> {
  const email = normalEmail(String(input?.email ?? ""));
  if (!EMAIL.test(email) || email.length > 254) return refused(COPY.badEmail, "email");
  const m = await manager();
  if ("error" in m) return refused(m.error);
  const { viewer, db } = m;
  if (!assignable(input.role, viewer)) return refused(COPY.badRole);
  const role = input.role;
  const env = process.env;

  const counted = await countInvite(env, viewer.firm.id, viewer.id);
  if (counted === "limited") return refused(COPY.tooManyInvites);
  if (counted === "unavailable") return refused(COPY.inviteFailed);

  let account: Awaited<ReturnType<typeof findAccount>>;
  try {
    account = await findAccount(db, viewer.firm.id, email);
  } catch (err) {
    return failed(err, COPY.inviteFailed);
  }
  if (account?.inFirm) return refused(COPY.alreadyInFirm, "email");
  if (account) {
    try {
      await addTeamMember(db, actorOf(viewer), { userId: account.userId, role, invited: false });
    } catch (err) {
      return failed(err, COPY.inviteFailed);
    }
    refresh();
    return { ok: true, message: COPY.added(email) };
  }

  if (!supabaseAuthOn(env)) return refused(COPY.localInvite);
  const admin = supabaseAdmin(env);
  if (!admin) return refused(COPY.notSetUp);
  const sent = await admin.auth.admin.inviteUserByEmail(email).catch((err: unknown) => ({ data: { user: null }, error: err as Error }));
  const userId = sent.data?.user?.id;
  if (sent.error || !userId || !UUID.test(userId)) {
    console.error("[spector] Supabase Auth refused an invite", sent.error);
    return refused(COPY.inviteFailed);
  }
  try {
    await addTeamMember(db, actorOf(viewer), { userId, role, invited: true });
  } catch (err) {
    // The account was made for this invite only: take it back so a retry starts clean.
    await admin.auth.admin.deleteUser(userId).catch(() => undefined);
    return failed(err, COPY.inviteFailed);
  }
  refresh();
  return { ok: true, message: COPY.invited(email) };
}

export async function changeRole(userId: string, role: string): Promise<TeamResult> {
  if (!UUID.test(String(userId))) return refused(COPY.roleFailed);
  const m = await manager();
  if ("error" in m) return refused(m.error);
  if (!assignable(role, m.viewer)) return refused(COPY.badRole);
  try {
    await changeTeamRole(m.db, actorOf(m.viewer), userId, role);
  } catch (err) {
    return failed(err, COPY.roleFailed);
  }
  refresh();
  return { ok: true, message: COPY.roleChanged };
}

export async function removeMember(userId: string): Promise<TeamResult> {
  if (!UUID.test(String(userId))) return refused(COPY.removeFailed);
  const m = await manager();
  if ("error" in m) return refused(m.error);
  try {
    await removeTeamMember(m.db, actorOf(m.viewer), userId);
  } catch (err) {
    return failed(err, COPY.removeFailed);
  }
  refresh();
  return { ok: true, message: COPY.removed };
}

/** Sends the Invite email again to someone who hasn't joined yet. */
export async function resendInvite(userId: string): Promise<TeamResult> {
  if (!UUID.test(String(userId))) return refused(COPY.resendFailed);
  const m = await manager();
  if ("error" in m) return refused(m.error);
  const { viewer, db } = m;
  const env = process.env;
  let person;
  try {
    person = (await listTeam(db, actorOf(viewer))).find((p) => p.userId === userId);
  } catch (err) {
    return failed(err, COPY.resendFailed);
  }
  if (!person) return refused(COPY.notInFirm);
  if (!person.invited) return refused(COPY.joined);
  if (!supabaseAuthOn(env)) return refused(COPY.localInvite);
  const admin = supabaseAdmin(env);
  if (!admin) return refused(COPY.notSetUp);

  const counted = await countResend(env, viewer.firm.id, userId);
  if (counted === "limited") return refused(COPY.tooManyResends);
  if (counted === "unavailable") return refused(COPY.resendFailed);

  const sent = await admin.auth.admin.inviteUserByEmail(person.email).catch((err: unknown) => ({ error: err as Error }));
  if (sent.error) {
    console.error("[spector] Supabase Auth refused to resend an invite", sent.error);
    return refused(COPY.resendFailed);
  }
  try {
    await noteInviteResent(db, actorOf(viewer), userId);
  } catch (err) {
    return failed(err, COPY.resendFailed);
  }
  return { ok: true, message: COPY.resent(person.email) };
}

/** Cancels an invite: the person comes off the team, and their account goes too if it was made for nothing else. */
export async function cancelInvite(userId: string): Promise<TeamResult> {
  if (!UUID.test(String(userId))) return refused(COPY.cancelFailed);
  const m = await manager();
  if ("error" in m) return refused(m.error);
  let deleteAccount: boolean;
  try {
    ({ deleteAccount } = await cancelTeamInvite(m.db, actorOf(m.viewer), userId));
  } catch (err) {
    return failed(err, COPY.cancelFailed);
  }
  if (deleteAccount) {
    // Without Supabase Auth (local development) there is no account to take back. A failure leaves an account
    // with no firm and no sign-in: harmless, and logged.
    const admin = supabaseAdmin(process.env);
    const gone = await admin?.auth.admin.deleteUser(userId).catch((err: unknown) => ({ error: err as Error }));
    if (gone?.error) console.error("[spector] Could not delete a cancelled invite's account", gone.error);
  }
  refresh();
  return { ok: true, message: COPY.cancelled };
}
