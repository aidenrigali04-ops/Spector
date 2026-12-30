import { beforeAll, describe, expect, it } from "vitest";
import {
  cancelTeamInvite,
  changeTeamRole,
  deleteUnusedAccount,
  findAccount,
  inviteTeamMember,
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
  (await pg.query<{ role: string }>("select role::text as role from public.workspace_members where workspace_id = $1 and user_id = $2", [ws, user])).rows[0]?.role ??
  null;
const invitedAs = async (ws: string, user: string) =>
  (await pg.query<{ role: string }>("select role::text as role from public.member_invites where workspace_id = $1 and user_id = $2", [ws, user])).rows[0]?.role ??
  null;
const lastEvent = async (ws: string) =>
  (
    await pg.query<{ action: string; actor_id: string; target_id: string; detail: Record<string, unknown>; summary: string }>(
      "select action, actor_id::text as actor_id, target_id, detail, summary from public.audit_events where workspace_id = $1 order by id desc limit 1",
      [ws],
    )
  ).rows[0];
const signIn = (user: string) => pg.query("update auth.users set last_sign_in_at = clock_timestamp() where id = $1", [user]);
const clear = async (ws: string, user: string) => {
  await pg.query("delete from public.member_invites where workspace_id = $1 and user_id = $2", [ws, user]);
  await pg.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [ws, user]);
};

beforeAll(async () => {
  pg = await createTestDb();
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
  await pg.query("update auth.users set last_sign_in_at = now() - interval '1 day' where id <> $1", [INVITEE]);
  await pg.query("update public.profiles set display_name = 'Olive Owner' where id = $1", [OWNER]);
  await pg.query("update public.profiles set display_name = 'Oscar Outsider', title = 'Partner' where id = $1", [OUTSIDER]);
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
      const r = await tx.query("update public.workspace_members set role = $3::public.member_role where workspace_id = $1 and user_id = $2 returning user_id", [ws, user, role]);
      return r.rows.length;
    });
  const removed = (as: string, ws: string, user: string) =>
    asUser(pg, as, async (tx) => (await tx.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2 returning user_id", [ws, user])).rows.length);

  it("nobody adds a membership directly, owners and admins included: people join through an invite", async () => {
    for (const as of [OWNER, ADMIN, LAWYER, INVITEE]) await expect(insert(as, firm, INVITEE, "paralegal")).rejects.toThrow(/row-level security/);
  });

  it("only an owner makes or changes an owner", async () => {
    await expect(update(ADMIN, firm, LAWYER, "owner")).rejects.toThrow(/row-level security/);
    expect(await update(OWNER, firm, LAWYER, "owner")).toBe(1);
    expect(await update(ADMIN, firm, OWNER, "staff")).toBe(0);
  });

  it("nobody changes their own role, and a member can't raise their own", async () => {
    expect(await update(LAWYER, firm, LAWYER, "admin")).toBe(0);
    expect(await update(ADMIN, firm, ADMIN, "owner")).toBe(0);
    expect(await update(OWNER, firm, OWNER, "staff")).toBe(0);
    expect(await update(LAWYER, firm, ADMIN, "staff")).toBe(0);
    expect(await roleOf(firm, LAWYER)).toBe("attorney");
  });

  it("an admin removes people but not an owner; a member removes no one but may leave", async () => {
    expect(await removed(ADMIN, firm, LAWYER)).toBe(1);
    expect(await removed(ADMIN, firm, OWNER)).toBe(0);
    expect(await removed(LAWYER, firm, ADMIN)).toBe(0);
    expect(await removed(LAWYER, firm, LAWYER)).toBe(1);
  });

  it("another firm can't see or change your people", async () => {
    const seen = await asUser(pg, OUTSIDER, async (tx) => (await tx.query("select user_id from public.workspace_members where workspace_id = $1", [firm])).rows.length);
    expect(seen).toBe(0);
    expect(await update(OUTSIDER, firm, LAWYER, "staff")).toBe(0);
    expect(await removed(OUTSIDER, firm, LAWYER)).toBe(0);
    await expect(listTeam(db, { userId: OUTSIDER, firmId: firm })).resolves.toEqual([]);
    await expect(changeTeamRole(db, { userId: OUTSIDER, firmId: firm }, LAWYER, "staff")).rejects.toThrow(TEAM_COPY.notInFirm);
    await expect(removeTeamMember(db, { userId: OUTSIDER, firmId: firm }, LAWYER)).rejects.toThrow(TEAM_COPY.notInFirm);
    await expect(inviteTeamMember(db, { userId: OUTSIDER, firmId: firm }, { userId: OUTSIDER, role: "owner" })).rejects.toThrow(/Only owners and admins/);
    expect(await roleOf(firm, LAWYER)).toBe("attorney");
  });

  it("invites: owners and admins read their firm's; members and other firms don't; nobody writes them directly", async () => {
    await inviteTeamMember(db, admin(), { userId: INVITEE, role: "staff" });
    try {
      const read = (as: string) => asUser(pg, as, async (tx) => (await tx.query("select user_id from public.member_invites where workspace_id = $1", [firm])).rows.length);
      expect(await read(OWNER)).toBe(1);
      expect(await read(ADMIN)).toBe(1);
      expect(await read(LAWYER)).toBe(0);
      expect(await read(OUTSIDER)).toBe(0);
      expect(await read(INVITEE)).toBe(0);
      await expect(
        asUser(pg, OWNER, (tx) => tx.query("insert into public.member_invites (workspace_id, user_id, role) values ($1, $2, 'staff')", [firm, OUTSIDER])),
      ).rejects.toThrow(/permission denied/);
      await expect(asUser(pg, OWNER, (tx) => tx.query("update public.member_invites set role = 'owner' where workspace_id = $1", [firm]))).rejects.toThrow(/permission denied/);
      await expect(asUser(pg, OWNER, (tx) => tx.query("delete from public.member_invites where workspace_id = $1", [firm]))).rejects.toThrow(/permission denied/);
    } finally {
      await clear(firm, INVITEE);
    }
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

describe("invites", () => {
  it("a new account and an existing one are invited alike, and listed alike: an email, no name, Invited", async () => {
    await inviteTeamMember(db, admin(), { userId: INVITEE, role: "paralegal" });
    await inviteTeamMember(db, admin(), { userId: OUTSIDER, role: "staff" });
    try {
      expect(await lastEvent(firm)).toEqual(
        expect.objectContaining({ action: "member.invited", actor_id: ADMIN, target_id: OUTSIDER, summary: "Invited outsider@elsewhere.example as staff" }),
      );
      // Neither is a member yet.
      expect(await roleOf(firm, INVITEE)).toBeNull();
      expect(await roleOf(firm, OUTSIDER)).toBeNull();
      const team = await listTeam(db, admin());
      expect(team.filter((m) => m.invited).map(({ userId, role, name, title, email }) => ({ userId, role, name, title, email }))).toEqual([
        { userId: INVITEE, role: "paralegal", name: "", title: null, email: "Invitee@Team.example" },
        { userId: OUTSIDER, role: "staff", name: "", title: null, email: "outsider@elsewhere.example" },
      ]);
      // A member sees the people who have joined, not the invites; nor can they read an invitee's profile.
      expect((await listTeam(db, lawyer())).map((m) => m.userId)).toEqual([OWNER, ADMIN, LAWYER]);
      const profile = await asUser(pg, ADMIN, async (tx) => (await tx.query("select display_name from public.profiles where id = $1", [OUTSIDER])).rows.length);
      expect(profile).toBe(0);

      await expect(inviteTeamMember(db, owner(), { userId: INVITEE, role: "staff" })).rejects.toThrow(TEAM_COPY.alreadyInFirm);
      await expect(inviteTeamMember(db, lawyer(), { userId: LAWYER, role: "staff" })).rejects.toThrow(/Only owners and admins/);
      await expect(inviteTeamMember(db, admin(), { userId: LAWYER, role: "owner" })).rejects.toThrow(/only an owner/);
    } finally {
      await clear(firm, INVITEE);
      await clear(firm, OUTSIDER);
    }
  });

  describe("at sign-in", () => {
    let n = 0;
    /** A fresh account, as Supabase's invite makes one: never signed in. */
    const fresh = async () => {
      const id = `00000000-0000-4000-8000-0000000008${String(++n).padStart(2, "0")}`;
      await createUser(pg, id, `fresh${n}@team.example`);
      return id;
    };

    it("an invite that made the account becomes a membership at first sign-in, logged as theirs", async () => {
      const NEW = await fresh();
      await inviteTeamMember(db, admin(), { userId: NEW, role: "paralegal" });
      await signIn(NEW);
      expect(await roleOf(firm, NEW)).toBe("paralegal");
      expect(await invitedAs(firm, NEW)).toBeNull();
      expect(await lastEvent(firm)).toEqual(expect.objectContaining({ action: "member.joined", actor_id: NEW, detail: { role: "paralegal" } }));
      await clear(firm, NEW);
    });

    it("an account that already existed never joins by itself", async () => {
      await inviteTeamMember(db, admin(), { userId: OUTSIDER, role: "paralegal" });
      try {
        await signIn(OUTSIDER);
        expect(await roleOf(firm, OUTSIDER)).toBeNull();
        expect(await invitedAs(firm, OUTSIDER)).toBe("paralegal");
      } finally {
        await clear(firm, OUTSIDER);
      }
    });

    it("an invite over 7 days old doesn't join", async () => {
      const NEW = await fresh();
      await inviteTeamMember(db, admin(), { userId: NEW, role: "staff" });
      await pg.query("update public.member_invites set invited_at = now() - interval '8 days' where user_id = $1", [NEW]);
      await signIn(NEW);
      expect(await roleOf(firm, NEW)).toBeNull();
      expect(await invitedAs(firm, NEW)).toBe("staff");
      await clear(firm, NEW);
    });

    it("an invite whose sender may no longer grant the role, or is gone, doesn't join", async () => {
      // An admin demoted since.
      const NEW = await fresh();
      await inviteTeamMember(db, admin(), { userId: NEW, role: "staff" });
      await pg.query("update public.workspace_members set role = 'attorney' where workspace_id = $1 and user_id = $2", [firm, ADMIN]);
      try {
        await signIn(NEW);
        expect(await roleOf(firm, NEW)).toBeNull();
      } finally {
        await pg.query("update public.workspace_members set role = 'admin' where workspace_id = $1 and user_id = $2", [firm, ADMIN]);
        await clear(firm, NEW);
      }
      // A sender who left the firm, and one whose account is gone (the invite is orphaned).
      const LEFT_INVITEE = await fresh();
      await pg.query("insert into public.member_invites (workspace_id, user_id, role, invited_by, auto_join) values ($1, $2, 'staff', $3, true)", [firm, LEFT_INVITEE, OUTSIDER]);
      const ORPHAN = await fresh();
      await pg.query("insert into public.member_invites (workspace_id, user_id, role, invited_by, auto_join) values ($1, $2, 'staff', null, true)", [firm, ORPHAN]);
      await signIn(LEFT_INVITEE);
      await signIn(ORPHAN);
      expect(await roleOf(firm, LEFT_INVITEE)).toBeNull();
      expect(await roleOf(firm, ORPHAN)).toBeNull();
      expect(await invitedAs(firm, ORPHAN)).toBe("staff");
      await clear(firm, LEFT_INVITEE);
      await clear(firm, ORPHAN);
    });

    it("never stops a sign-in: if joining fails, the sign-in goes through and the invite stays", async () => {
      const NEW = await fresh();
      await inviteTeamMember(db, admin(), { userId: NEW, role: "staff" });
      await pg.exec(`create function public.zz_test_refuse() returns trigger language plpgsql as $$ begin raise exception 'refused for the test'; end $$;
        create trigger zz_test_refuse before insert on public.workspace_members for each row execute function public.zz_test_refuse();`);
      try {
        await expect(signIn(NEW)).resolves.toBeDefined();
        const r = await pg.query<{ signed: boolean }>("select last_sign_in_at is not null as signed from auth.users where id = $1", [NEW]);
        expect(r.rows[0]?.signed).toBe(true);
        expect(await roleOf(firm, NEW)).toBeNull();
        expect(await invitedAs(firm, NEW)).toBe("staff");
      } finally {
        await pg.exec("drop trigger zz_test_refuse on public.workspace_members; drop function public.zz_test_refuse();");
        await clear(firm, NEW);
      }
    });
  });

  it("resends and cancels an invite, and logs both; not once they've joined", async () => {
    await inviteTeamMember(db, admin(), { userId: INVITEE, role: "staff" });
    await noteInviteResent(db, admin(), INVITEE);
    expect(await lastEvent(firm)).toEqual(
      expect.objectContaining({ action: "member.invite_resent", target_id: INVITEE, detail: { role: "staff" }, summary: "Renewed the invite for Invitee@Team.example" }),
    );
    await expect(noteInviteResent(db, lawyer(), INVITEE)).rejects.toThrow(/Only owners and admins/);

    expect(await cancelTeamInvite(db, admin(), INVITEE)).toEqual({ deleteAccount: true });
    expect(await invitedAs(firm, INVITEE)).toBeNull();
    expect(await lastEvent(firm)).toEqual(expect.objectContaining({ action: "member.invite_cancelled", target_id: INVITEE }));

    // Invited elsewhere too, or an account that has signed in: the account stays.
    await pg.query("insert into public.member_invites (workspace_id, user_id, role) values ($1, $2, 'staff')", [otherFirm, INVITEE]);
    await inviteTeamMember(db, admin(), { userId: INVITEE, role: "staff" });
    expect(await cancelTeamInvite(db, admin(), INVITEE)).toEqual({ deleteAccount: false });
    await clear(otherFirm, INVITEE);
    await inviteTeamMember(db, admin(), { userId: OUTSIDER, role: "staff" });
    expect(await cancelTeamInvite(db, admin(), OUTSIDER)).toEqual({ deleteAccount: false });

    await expect(noteInviteResent(db, admin(), LAWYER)).rejects.toThrow(TEAM_COPY.joined);
    await expect(cancelTeamInvite(db, admin(), LAWYER)).rejects.toThrow(TEAM_COPY.joined);
  });

  it("an unused account is deleted only when it still is, under its lock", async () => {
    const SPARE = "00000000-0000-4000-8000-0000000007c1";
    await createUser(pg, SPARE, "spare@team.example");
    const removedIds: string[] = [];
    const remove = async (id: string) => {
      removedIds.push(id);
      return true;
    };
    // Invited by another firm meanwhile: kept.
    await pg.query("insert into public.member_invites (workspace_id, user_id, role) values ($1, $2, 'staff')", [otherFirm, SPARE]);
    expect(await deleteUnusedAccount(db, SPARE, remove)).toBe(false);
    await clear(otherFirm, SPARE);
    expect(await deleteUnusedAccount(db, SPARE, remove)).toBe(true);
    expect(await deleteUnusedAccount(db, LAWYER, remove)).toBe(false);
    expect(removedIds).toEqual([SPARE]);
  });

  it("refuses anyone signed out, and members reading sign-in times, without crashing", async () => {
    await expect(asAnon(pg, (tx) => tx.query("select * from public.firm_team($1)", [firm]))).rejects.toThrow(/Sign in first/);
    await expect(asAnon(pg, (tx) => tx.query("select public.remove_firm_member($1, $2)", [firm, LAWYER]))).rejects.toThrow(/Sign in first/);
    await expect(asUser(pg, LAWYER, (tx) => tx.query("select private.unused_account($1)", [INVITEE]))).rejects.toThrow(/only the server/);
    await expect(asUser(pg, LAWYER, (tx) => tx.query("select private.lock_account($1)", [INVITEE]))).rejects.toThrow(/only the server/);
    await expect(asUser(pg, LAWYER, (tx) => tx.query("select private.invite_still_good($1, $2)", [firm, INVITEE]))).rejects.toThrow(/only the server/);
  });

  it("finds an account by email in any case, and says whether it's already at the firm or invited", async () => {
    expect(await findAccount(db, firm, "  invitee@TEAM.example ")).toEqual({ userId: INVITEE, inFirm: false });
    expect(await findAccount(db, firm, "lawyer@team.example")).toEqual({ userId: LAWYER, inFirm: true });
    expect(await findAccount(db, firm, "nobody@team.example")).toBeNull();
    await inviteTeamMember(db, admin(), { userId: INVITEE, role: "staff" });
    expect(await findAccount(db, firm, "invitee@team.example")).toEqual({ userId: INVITEE, inFirm: true });
    await clear(firm, INVITEE);
  });
});

describe("roles and removal", () => {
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

  it("reads the role it acts on as it locks the row, so an owner made meanwhile is out of an admin's reach", async () => {
    // The promotion lands in the same transaction just before the admin's call: the call sees it, as it would see
    // a committed one after waiting for the row lock.
    await expect(
      pg.transaction(async (tx) => {
        await tx.query("update public.workspace_members set role = 'owner' where workspace_id = $1 and user_id = $2", [firm, LAWYER]);
        await tx.exec("set local role authenticated");
        await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [ADMIN]);
        await tx.query("select public.remove_firm_member($1, $2)", [firm, LAWYER]);
      }),
    ).rejects.toThrow(/only an owner/);
    expect(await roleOf(firm, LAWYER)).toBe("attorney");
  });

  it("removes someone at once; their work and mail stay under their name, and nobody new can be given it", async () => {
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
    const mailbox = (
      await pg.query<{ id: string }>("insert into public.mailboxes (workspace_id, owner_id, address) values ($1, $2, 'leaver@team.example') returning id", [firm, LEAVER])
    ).rows[0]!.id;
    const thread = (
      await pg.query<{ id: string }>(
        "insert into public.mail_threads (mailbox_id, workspace_id, subject, client_id, last_message_at) values ($1, $2, 'Engagement', $3, now()) returning id",
        [mailbox, firm, client],
      )
    ).rows[0]!.id;
    await pg.query(
      "insert into public.mail_messages (thread_id, workspace_id, direction, from_address, sent_at, body_text) values ($1, $2, 'inbound', 'client@leaver.example', now(), 'Signed.')",
      [thread, firm],
    );
    await pg.query("insert into public.audit_events (workspace_id, actor_id, action) values ($1, $2, 'signed_in')", [firm, LEAVER]);
    const run = (
      await pg.query<{ id: string }>(
        "insert into public.verification_runs (workspace_id, task, spector_model, status, run_ref, created_by) values ($1, 'cite_check', 'auto', 'completed', 'wrun_leaver', $2) returning id",
        [firm, LEAVER],
      )
    ).rows[0]!.id;

    await expect(removeTeamMember(db, admin(), ADMIN)).rejects.toThrow(TEAM_COPY.self);
    await expect(removeTeamMember(db, lawyer(), LEAVER)).rejects.toThrow(/Only owners and admins/);
    await removeTeamMember(db, admin(), LEAVER);
    expect(await roleOf(firm, LEAVER)).toBeNull();
    expect(await lastEvent(firm)).toEqual(expect.objectContaining({ action: "member.removed", actor_id: ADMIN, target_id: LEAVER, detail: { role: "attorney" } }));
    expect((await pg.query("select responsible_id::text as r from public.clients where id = $1", [client])).rows).toEqual([{ r: LEAVER }]);
    expect((await pg.query("select assignee_id::text as a from public.tasks where id = $1", [task])).rows).toEqual([{ a: LEAVER }]);
    // The mail survives: mailbox, filed thread and message.
    expect((await pg.query("select owner_id::text as o from public.mailboxes where id = $1", [mailbox])).rows).toEqual([{ o: LEAVER }]);
    expect((await pg.query("select client_id::text as c from public.mail_threads where id = $1", [thread])).rows).toEqual([{ c: client }]);
    expect((await pg.query("select body_text from public.mail_messages where thread_id = $1", [thread])).rows).toEqual([{ body_text: "Signed." }]);

    // With their own id they no longer reach any of it: their mail, their audit rows, their runs.
    const reach = await asUser(pg, LEAVER, async (tx) => ({
      mailboxes: (await tx.query("select id from public.mailboxes")).rows.length,
      threads: (await tx.query("select id from public.mail_threads")).rows.length,
      messages: (await tx.query("select id from public.mail_messages")).rows.length,
      audit: (await tx.query("select id from public.audit_events where workspace_id = $1", [firm])).rows.length,
      runsDeleted: (await tx.query("delete from public.verification_runs where id = $1 returning id", [run])).rows.length,
    }));
    expect(reach).toEqual({ mailboxes: 0, threads: 0, messages: 0, audit: 0, runsDeleted: 0 });

    // Their old task can still be edited, and given to someone at the firm; not to them again.
    await pg.query("update public.tasks set title = 'Call back soon' where id = $1", [task]);
    await expect(
      pg.query("insert into public.tasks (workspace_id, title, client_id, assignee_id, created_by) values ($1, 'New', $2, $3, $4)", [firm, client, LEAVER, OWNER]),
    ).rejects.toMatchObject({ code: "23503" });
    await pg.query("update public.tasks set assignee_id = $2 where id = $1", [task, LAWYER]);
    await expect(pg.query("update public.tasks set assignee_id = $2 where id = $1", [task, LEAVER])).rejects.toThrow(/foreign key/);
    await expect(pg.query("update public.clients set responsible_id = $2 where id = $1", [client, OUTSIDER])).rejects.toThrow(/foreign key/);

    // Deleting the account leaves nothing pointing at it: the client's references are cleared; the mailbox refuses it.
    await expect(pg.query("delete from auth.users where id = $1", [LEAVER])).rejects.toThrow(/foreign key/);
    await pg.query("delete from public.mail_messages where thread_id = $1", [thread]);
    await pg.query("delete from public.mail_threads where id = $1", [thread]);
    await pg.query("delete from public.mailboxes where id = $1", [mailbox]);
    await pg.query("delete from public.verification_runs where id = $1", [run]);
  });

  it("an account's deletion clears the nullable references to it", async () => {
    const BRIEF = "00000000-0000-4000-8000-0000000007b2";
    await createUser(pg, BRIEF, "brief@team.example");
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, BRIEF]);
    const client = (
      await pg.query<{ id: string }>(
        "insert into public.clients (workspace_id, kind, name, created_by, responsible_id) values ($1, 'organization', 'Brief Co', $2, $3) returning id",
        [firm, OWNER, BRIEF],
      )
    ).rows[0]!.id;
    await pg.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, BRIEF]);
    await pg.query("delete from auth.users where id = $1", [BRIEF]);
    expect((await pg.query("select responsible_id from public.clients where id = $1", [client])).rows).toEqual([{ responsible_id: null }]);
  });

  it("no foreign key to the roster refuses or cascades a removal into the firm's records", async () => {
    const pointing = async (at: string) =>
      (await pg.query<{ tbl: string }>("select conrelid::regclass::text as tbl from pg_constraint where contype = 'f' and confrelid = $1::regclass order by 1", [at])).rows.map((r) => r.tbl);
    // Those that go with a membership hang off its anchor, which stays while a workspace is set aside (20261229000112).
    expect(await pointing("public.workspace_members")).toEqual([]);
    // Only what's the member's own goes with them: their calendar list, calendar settings and working hours, their
    // seats in channels (their messages stay), follows, whether they're active, their status, their settings for
    // Messages, notices and notification choices, their own sections of Messages' sidebar, the threads they follow, and
    // their switch for keeping a tool's clients up to date (what it brought in stays).
    expect(await pointing("public.member_anchors")).toEqual([
      "calendar_list",
      "calendar_preferences",
      "calendar_settings",
      "channel_members",
      "follows",
      "integration_updates",
      "member_presence",
      "member_status",
      "message_prefs",
      "notification_preferences",
      "notifications",
      "sidebar_sections",
      "thread_follows",
    ]);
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
