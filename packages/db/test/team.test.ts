import { beforeAll, describe, expect, it } from "vitest";
import {
  addTeamMember,
  cancelTeamInvite,
  changeTeamRole,
  findAccount,
  listTeam,
  noteInviteResent,
  removeTeamMember,
  TEAM_COPY,
  teamRefusal,
  type SpectorDb,
} from "../src";
import { asAnon, asUser, createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

// Team invites (20261210000000). A synthetic firm; every name and address is invented.
const OWNER = "00000000-0000-4000-8000-0000000007a1";
const ADMIN = "00000000-0000-4000-8000-0000000007a2";
const LAWYER = "00000000-0000-4000-8000-0000000007a3";
const INVITEE = "00000000-0000-4000-8000-0000000007a4";
const OUTSIDER = "00000000-0000-4000-8000-0000000007ff";

let pg: TestPg;
let db: SpectorDb;
let firm: string;
let otherFirm: string;

const roleOf = async (ws: string, user: string) =>
  (await pg.query<{ role: string }>("select role::text as role from public.workspace_members where workspace_id = $1 and user_id = $2", [ws, user])).rows[0]?.role ?? null;

const lastEvent = async (ws: string) =>
  (
    await pg.query<{ action: string; actor_id: string; target_id: string; detail: Record<string, unknown>; summary: string }>(
      "select action, actor_id::text as actor_id, target_id, detail, summary from public.audit_events where workspace_id = $1 order by id desc limit 1",
      [ws],
    )
  ).rows[0];

const signedIn = (user: string) => pg.query("update auth.users set last_sign_in_at = now() where id = $1", [user]);

beforeAll(async () => {
  pg = await createTestDb();
  // The Supabase stand-in has no sign-in time; the real auth.users does. Add it here so status can be tested.
  await pg.exec(`do $$ begin
    if not exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'last_sign_in_at') then
      alter table auth.users add column last_sign_in_at timestamptz;
    end if;
  end $$`);
  db = testSpectorDb(pg);
  for (const [id, email] of [
    [OWNER, "owner@team.example"],
    [ADMIN, "admin@team.example"],
    [LAWYER, "lawyer@team.example"],
    [INVITEE, "Invitee@Team.example"],
    [OUTSIDER, "outsider@elsewhere.example"],
  ] as const) {
    await createUser(pg, id, email);
  }
  await pg.query("update auth.users set last_sign_in_at = now() where id <> $1", [INVITEE]);
  await pg.query("update public.profiles set display_name = 'Olive Owner' where id = $1", [OWNER]);
  firm = (await pg.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Team LLP', $1) returning id", [OWNER])).rows[0]!.id;
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'attorney')", [firm, ADMIN, LAWYER]);
  otherFirm = (await pg.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Elsewhere PLLC', $1) returning id", [OUTSIDER]))
    .rows[0]!.id;
}, 60_000);

const owner = () => ({ userId: OWNER, firmId: firm });
const admin = () => ({ userId: ADMIN, firmId: firm });
const lawyer = () => ({ userId: LAWYER, firmId: firm });

describe("who may change the roster (row-level security)", () => {
  const insert = (as: string, ws: string, user: string, role: string) =>
    asUser(pg, as, (tx) => tx.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, $3::public.member_role)", [ws, user, role]));
  const update = (as: string, ws: string, user: string, role: string) =>
    asUser(pg, as, async (tx) => {
      const r = await tx.query<{ role: string }>(
        "update public.workspace_members set role = $3::public.member_role where workspace_id = $1 and user_id = $2 returning role::text as role",
        [ws, user, role],
      );
      return r.rows.length;
    });

  it("owners and admins add people; nobody else does", async () => {
    await expect(insert(OWNER, firm, INVITEE, "paralegal")).resolves.toBeDefined();
    await expect(insert(ADMIN, firm, INVITEE, "paralegal")).resolves.toBeDefined();
    await expect(insert(LAWYER, firm, INVITEE, "paralegal")).rejects.toThrow(/row-level security/);
    await expect(insert(INVITEE, firm, INVITEE, "owner")).rejects.toThrow(/row-level security/);
  });

  it("only an owner makes an owner", async () => {
    await expect(insert(ADMIN, firm, INVITEE, "owner")).rejects.toThrow(/row-level security/);
    await expect(insert(OWNER, firm, INVITEE, "owner")).resolves.toBeDefined();
    await expect(update(ADMIN, firm, LAWYER, "owner")).rejects.toThrow(/row-level security/);
    expect(await update(OWNER, firm, LAWYER, "owner")).toBe(1);
  });

  it("nobody changes their own role, and a member can't raise their own", async () => {
    expect(await update(LAWYER, firm, LAWYER, "admin")).toBe(0);
    expect(await update(ADMIN, firm, ADMIN, "owner")).toBe(0);
    expect(await update(OWNER, firm, OWNER, "staff")).toBe(0);
    expect(await update(LAWYER, firm, ADMIN, "staff")).toBe(0);
    expect(await roleOf(firm, LAWYER)).toBe("attorney");
  });

  it("an admin removes people but not an owner; a member removes no one but may leave", async () => {
    const removed = (as: string, user: string) =>
      asUser(pg, as, async (tx) => (await tx.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2 returning user_id", [firm, user])).rows.length);
    expect(await removed(ADMIN, LAWYER)).toBe(1);
    expect(await removed(ADMIN, OWNER)).toBe(0);
    expect(await removed(LAWYER, ADMIN)).toBe(0);
    expect(await removed(LAWYER, LAWYER)).toBe(1);
  });

  it("another firm can't see or change your people", async () => {
    const seen = await asUser(pg, OUTSIDER, async (tx) => (await tx.query("select user_id from public.workspace_members where workspace_id = $1", [firm])).rows.length);
    expect(seen).toBe(0);
    await expect(insert(OUTSIDER, firm, OUTSIDER, "staff")).rejects.toThrow(/row-level security/);
    expect(await update(OUTSIDER, firm, LAWYER, "staff")).toBe(0);
    const removed = await asUser(pg, OUTSIDER, async (tx) => (await tx.query("delete from public.workspace_members where workspace_id = $1 returning user_id", [firm])).rows.length);
    expect(removed).toBe(0);
    await expect(listTeam(db, { userId: OUTSIDER, firmId: firm })).resolves.toEqual([]);
    await expect(changeTeamRole(db, { userId: OUTSIDER, firmId: firm }, LAWYER, "staff")).rejects.toThrow(/They aren't in the firm|Only owners/);
    await expect(removeTeamMember(db, { userId: OUTSIDER, firmId: firm }, LAWYER)).rejects.toThrow(/They aren't in the firm|Only owners/);
    expect(await roleOf(firm, LAWYER)).toBe("attorney");
  });

  it("a personal workspace's roster can't be changed through the API", async () => {
    const personal = (await pg.query<{ id: string }>("select id from public.workspaces where kind = 'personal' and created_by = $1", [OWNER])).rows[0]!.id;
    await expect(insert(OWNER, personal, LAWYER, "staff")).rejects.toThrow(/row-level security/);
  });
});

describe("the last owner", () => {
  it("can't be removed or demoted, even by the server", async () => {
    await expect(pg.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, OWNER])).rejects.toThrow(TEAM_COPY.lastOwner);
    await expect(pg.query("update public.workspace_members set role = 'admin' where workspace_id = $1 and user_id = $2", [firm, OWNER])).rejects.toThrow(
      TEAM_COPY.lastOwner,
    );
    await expect(asUser(pg, OWNER, (tx) => tx.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, OWNER]))).rejects.toThrow(
      TEAM_COPY.lastOwner,
    );
    expect(await roleOf(firm, OWNER)).toBe("owner");
  });

  it("with a second owner, one may go", async () => {
    await pg.query("update public.workspace_members set role = 'owner' where workspace_id = $1 and user_id = $2", [firm, ADMIN]);
    try {
      const left = await asUser(pg, OWNER, async (tx) => {
        const r = await tx.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2 returning user_id", [firm, OWNER]);
        return r.rows.length;
      });
      expect(left).toBe(1);
    } finally {
      await pg.query("update public.workspace_members set role = 'admin' where workspace_id = $1 and user_id = $2", [firm, ADMIN]);
    }
  });

  it("doesn't stop an account being deleted", async () => {
    const GONE = "00000000-0000-4000-8000-0000000007b9";
    await createUser(pg, GONE, "gone@team.example");
    await pg.query("delete from auth.users where id = $1", [GONE]);
    expect((await pg.query("select 1 from public.workspace_members where user_id = $1", [GONE])).rows).toHaveLength(0);
  });
});

describe("the app's calls", () => {
  it("adds an invited person, lists them as invited, and logs the invite", async () => {
    await addTeamMember(db, admin(), { userId: INVITEE, role: "paralegal", invited: true });
    try {
      expect(await lastEvent(firm)).toEqual(
        expect.objectContaining({ action: "member.invited", actor_id: ADMIN, target_id: INVITEE, detail: { role: "paralegal" } }),
      );
      const team = await listTeam(db, lawyer());
      expect(team.map((m) => [m.userId, m.role, m.invited])).toEqual([
        [OWNER, "owner", false],
        [ADMIN, "admin", false],
        [LAWYER, "attorney", false],
        [INVITEE, "paralegal", true],
      ]);
      expect(team[0]).toEqual(expect.objectContaining({ name: "Olive Owner", email: "owner@team.example" }));
      await expect(addTeamMember(db, owner(), { userId: INVITEE, role: "staff", invited: false })).rejects.toThrow(TEAM_COPY.alreadyInFirm);
    } finally {
      await pg.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, INVITEE]);
    }
  });

  it("an existing account is added, not invited; members and admins-making-owners are refused", async () => {
    await addTeamMember(db, owner(), { userId: OUTSIDER, role: "staff", invited: false });
    try {
      expect(await lastEvent(firm)).toEqual(expect.objectContaining({ action: "member.added", target_id: OUTSIDER }));
    } finally {
      await pg.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, OUTSIDER]);
    }
    await expect(addTeamMember(db, lawyer(), { userId: INVITEE, role: "staff", invited: true })).rejects.toThrow(/Only owners and admins/);
    await expect(addTeamMember(db, admin(), { userId: INVITEE, role: "owner", invited: true })).rejects.toThrow(/Only owners and admins/);
  });

  it("changes a role and logs it; never your own, and only an owner touches an owner", async () => {
    await changeTeamRole(db, admin(), LAWYER, "staff");
    expect(await roleOf(firm, LAWYER)).toBe("staff");
    expect(await lastEvent(firm)).toEqual(expect.objectContaining({ action: "member.role_changed", detail: { from: "attorney", to: "staff" } }));
    await changeTeamRole(db, admin(), LAWYER, "attorney");

    await expect(changeTeamRole(db, admin(), ADMIN, "owner")).rejects.toThrow(TEAM_COPY.ownRole);
    await expect(changeTeamRole(db, lawyer(), LAWYER, "admin")).rejects.toThrow(TEAM_COPY.ownRole);
    await expect(changeTeamRole(db, lawyer(), ADMIN, "staff")).rejects.toThrow(/Only owners and admins/);
    await expect(changeTeamRole(db, admin(), OWNER, "staff")).rejects.toThrow(/only an owner/);
    await expect(changeTeamRole(db, admin(), LAWYER, "owner")).rejects.toThrow(/only an owner/);
  });

  it("removes someone at once; their work keeps their name, and nobody new can be given it", async () => {
    const LEAVER = "00000000-0000-4000-8000-0000000007b1";
    await createUser(pg, LEAVER, "leaver@team.example");
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, LEAVER]);
    const client = (
      await pg.query<{ id: string }>(
        "insert into public.clients (workspace_id, kind, name, created_by, responsible_id, originating_id) values ($1, 'organization', 'Leaver Co', $2, $3, $3) returning id",
        [firm, OWNER, LEAVER],
      )
    ).rows[0]!.id;
    const task = (
      await pg.query<{ id: string }>(
        "insert into public.tasks (workspace_id, title, client_id, assignee_id, created_by) values ($1, 'Call back', $2, $3, $3) returning id",
        [firm, client, LEAVER],
      )
    ).rows[0]!.id;

    await expect(removeTeamMember(db, admin(), ADMIN)).rejects.toThrow(TEAM_COPY.self);
    await expect(removeTeamMember(db, lawyer(), LEAVER)).rejects.toThrow(/Only owners and admins/);
    await removeTeamMember(db, admin(), LEAVER);
    expect(await roleOf(firm, LEAVER)).toBeNull();
    expect(await lastEvent(firm)).toEqual(expect.objectContaining({ action: "member.removed", actor_id: ADMIN, target_id: LEAVER, detail: { role: "attorney" } }));
    expect((await pg.query("select responsible_id::text as r from public.clients where id = $1", [client])).rows).toEqual([{ r: LEAVER }]);
    expect((await pg.query("select assignee_id::text as a from public.tasks where id = $1", [task])).rows).toEqual([{ a: LEAVER }]);

    // Their old task can still be edited, and given to someone at the firm; not to them again.
    await pg.query("update public.tasks set title = 'Call back soon' where id = $1", [task]);
    await expect(pg.query("insert into public.tasks (workspace_id, title, client_id, assignee_id, created_by) values ($1, 'New', $2, $3, $4)", [firm, client, LEAVER, OWNER])).rejects.toMatchObject({
      code: "23503",
    });
    await pg.query("update public.tasks set assignee_id = $2 where id = $1", [task, LAWYER]);
    await expect(pg.query("update public.tasks set assignee_id = $2 where id = $1", [task, LEAVER])).rejects.toThrow(/foreign key/);
    await expect(pg.query("update public.clients set responsible_id = $2 where id = $1", [client, OUTSIDER])).rejects.toThrow(/foreign key/);
  });

  it("no foreign key to the roster refuses a removal any more", async () => {
    const blocking = await pg.query<{ conname: string }>(
      "select conname from pg_constraint where contype = 'f' and confrelid = 'public.workspace_members'::regclass and confdeltype in ('a', 'r')",
    );
    expect(blocking.rows).toEqual([]);
  });

  it("resends and cancels an invite, and logs both; not once they've joined", async () => {
    await addTeamMember(db, admin(), { userId: INVITEE, role: "staff", invited: true });
    await noteInviteResent(db, admin(), INVITEE);
    expect(await lastEvent(firm)).toEqual(expect.objectContaining({ action: "member.invite_resent", target_id: INVITEE, detail: { role: "staff" } }));
    await expect(noteInviteResent(db, lawyer(), INVITEE)).rejects.toThrow(/Only owners and admins/);

    expect(await cancelTeamInvite(db, admin(), INVITEE)).toEqual({ deleteAccount: true });
    expect(await roleOf(firm, INVITEE)).toBeNull();
    expect(await lastEvent(firm)).toEqual(expect.objectContaining({ action: "member.invite_cancelled", target_id: INVITEE }));

    // In another firm too: the account stays.
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'staff')", [otherFirm, INVITEE]);
    await addTeamMember(db, admin(), { userId: INVITEE, role: "staff", invited: true });
    expect(await cancelTeamInvite(db, admin(), INVITEE)).toEqual({ deleteAccount: false });
    await pg.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [otherFirm, INVITEE]);

    // Joined: nothing to resend or cancel.
    await expect(noteInviteResent(db, admin(), LAWYER)).rejects.toThrow(TEAM_COPY.joined);
    await expect(cancelTeamInvite(db, admin(), LAWYER)).rejects.toThrow(TEAM_COPY.joined);
    await addTeamMember(db, admin(), { userId: INVITEE, role: "staff", invited: true });
    await signedIn(INVITEE);
    try {
      expect((await listTeam(db, admin())).find((m) => m.userId === INVITEE)?.invited).toBe(false);
      await expect(cancelTeamInvite(db, admin(), INVITEE)).rejects.toThrow(TEAM_COPY.joined);
    } finally {
      await pg.query("update auth.users set last_sign_in_at = null where id = $1", [INVITEE]);
      await pg.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, INVITEE]);
    }
  });

  it("refuses anyone signed out, without crashing", async () => {
    await expect(asAnon(pg, (tx) => tx.query("select * from public.firm_team($1)", [firm]))).rejects.toThrow(/Sign in first/);
    await expect(asAnon(pg, (tx) => tx.query("select public.remove_firm_member($1, $2)", [firm, LAWYER]))).rejects.toThrow(/Sign in first/);
    // A member can't read sign-in times through the helper.
    await expect(asUser(pg, LAWYER, (tx) => tx.query("select private.never_signed_in($1)", [INVITEE]))).rejects.toThrow(/permission denied/);
  });

  it("finds an account by email in any case, and says whether it's already at the firm", async () => {
    expect(await findAccount(db, firm, "  invitee@TEAM.example ")).toEqual({ userId: INVITEE, inFirm: false });
    expect(await findAccount(db, firm, "lawyer@team.example")).toEqual({ userId: LAWYER, inFirm: true });
    expect(await findAccount(db, firm, "nobody@team.example")).toBeNull();
  });

  it("turns the database's refusals into the sentence to show", () => {
    expect(teamRefusal(new Error(TEAM_COPY.lastOwner))).toBe(TEAM_COPY.lastOwner);
    expect(teamRefusal(new Error("You can't change your own role."))).toBe(TEAM_COPY.ownRole);
    expect(teamRefusal(new Error("connection reset"))).toBeNull();
  });
});

describe("invite limits", () => {
  it("the attempt table takes firm and member buckets", async () => {
    const hex = "a".repeat(64);
    await pg.query("insert into public.auth_attempt_counts (bucket, window_start, attempts) values ($1, now(), 1), ($2, now(), 1)", [
      `invite:firm:${hex}`,
      `invite_resend:member:${hex}`,
    ]);
    await expect(pg.query("insert into public.auth_attempt_counts (bucket, window_start, attempts) values ($1, now(), 1)", [`invite:team:${hex}`])).rejects.toThrow(
      /check constraint/,
    );
  });
});
