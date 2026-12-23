import "server-only";
import { cache } from "react";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember, requireMember } from "@/lib/member";
import { trialDaysLeft } from "@/lib/trial";

export type FirmRole =
  "owner" | "admin" | "member" | "attorney" | "paralegal" | "staff" | "billing";

/** The signed-in person and the firm they're working in: what every signed-in screen may show. */
export interface Viewer {
  id: string;
  name: string;
  email: string;
  title: string | null;
  firm: { id: string; name: string; timezone: string };
  role: FirmRole;
  /** The role as the screen says it: Owner, Attorney… */
  roleLabel: string;
  /** Days left in the firm's free trial, today counted; null when none is running. */
  trialDaysLeft?: number | null;
  /** Their other workspaces, for the switcher. */
  otherWorkspaces: { id: string; name: string }[];
}

/** What each firm role is called on screen. */
export const ROLE_LABELS: Record<FirmRole, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
  attorney: "Attorney",
  paralegal: "Paralegal",
  staff: "Staff",
  billing: "Billing",
};

/** Owners and admins run the firm's settings and read its whole audit log. */
export const administers = (role: FirmRole) => role === "owner" || role === "admin";

/**
 * The signed-in person at their firm (the app's sign-in: email, password and an emailed code; or "Sign in as" in
 * local development). Anyone else goes to sign-in. One read per request, however many components ask.
 */
export const getViewer = cache(async (): Promise<Viewer> => {
  const member = await requireMember();
  const db = await firmDbFromEnv();
  if (!db) throw new Error("There is no firm database (set SPECTOR_DATABASE_URL).");
  const { title, timezone, trialBegan, others } = await db.asMember(member.userId, async (q) => {
    // The trial's start is read off the row as JSON, not by its column's name, so this still answers on a database that
    // hasn't got the column yet (20261224011790): every signed-in page asks this, and a merge is live before its migrations.
    const me = await q.query<{ title: string | null; timezone: string; began: string | null }>(
      `select p.title, w.timezone, to_jsonb(w) ->> 'trial_started_at' as began
       from public.workspaces w left join public.profiles p on p.id = $1
       where w.id = $2`,
      [member.userId, member.firmId],
    );
    const ws = await q.query<{ id: string; name: string; kind: string }>(
      `select w.id, w.name, w.kind::text as kind
       from public.workspace_members m join public.workspaces w on w.id = m.workspace_id
       where m.user_id = $1 and w.id <> $2
       order by m.created_at`,
      [member.userId, member.firmId],
    );
    return {
      title: me.rows[0]?.title ?? null,
      timezone: me.rows[0]?.timezone ?? "America/New_York",
      trialBegan: me.rows[0]?.began ?? null,
      others: ws.rows,
    };
  });
  const role = member.role as FirmRole;
  return {
    id: member.userId,
    name: member.name || member.email,
    email: member.email,
    title,
    firm: { id: member.firmId, name: member.firmName, timezone },
    role,
    roleLabel: ROLE_LABELS[role] ?? role,
    trialDaysLeft: trialDaysLeft(trialBegan, new Date()),
    otherWorkspaces: others.map((w) => ({
      id: w.id,
      name: w.kind === "personal" ? "Personal workspace" : w.name,
    })),
  };
});

/**
 * The signed-in person, or null for a visitor: for the shell's frame, which also holds the pages open to a
 * visitor (home, checks, the shown modules). A members' page still calls `getViewer`, which sends a visitor
 * to sign in.
 */
export const getViewerOrNull = cache(async (): Promise<Viewer | null> => {
  const member = await currentMember();
  if (!member) return null;
  return getViewer();
});
