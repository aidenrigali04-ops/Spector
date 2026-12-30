import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { allowSeveralFirms, asUser, type TestPg, createTestDb, createTestDbBefore, createUser, ON_REAL_POSTGRES, seedTestFirm } from "./harness";

// Synthetic firms; every name and address is invented. Each fact gets its own firm, so the tests stay apart.
const OWNER = "00000000-0000-4000-8000-0000000005e1";
const ADMIN = "00000000-0000-4000-8000-0000000005e2";
const ATTORNEY = "00000000-0000-4000-8000-0000000005e3";
const OUTSIDER = "00000000-0000-4000-8000-0000000005e4";
const INVITEE = "00000000-0000-4000-8000-0000000005e5";

let db: TestPg;

const SETUP = "select profile, brand, data, team, started_at, hidden_at from public.firm_setup($1)";

async function newFirm(name: string): Promise<string> {
  return (
    await db.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', $1, $2) returning id", [
      name,
      OWNER,
    ])
  ).rows[0]!.id;
}

type SetupRow = { profile: boolean; brand: boolean; data: boolean; team: boolean; started_at: string | null; hidden_at: string | null };
const setupAs = (user: string, ws: string) => asUser(db, user, async (tx) => (await tx.query<SetupRow>(SETUP, [ws])).rows);

beforeAll(async () => {
  db = await createTestDb();
  await allowSeveralFirms(db);
  await createUser(db, OWNER, "rachel.lee@haleortiz.example");
  await createUser(db, ADMIN, "marcus.ortiz@haleortiz.example");
  await createUser(db, ATTORNEY, "priya.shah@haleortiz.example");
  await createUser(db, OUTSIDER, "someone@elsewhere.example");
  await createUser(db, INVITEE, "new.associate@haleortiz.example");
  await seedTestFirm(db);
}, 120_000);

describe("what a firm's setup has done", () => {
  it("starts with nothing done, never opened and not hidden", async () => {
    const firm = await newFirm("Hale & Ortiz LLP");
    expect(await setupAs(OWNER, firm)).toEqual([
      { profile: false, brand: false, data: false, team: false, started_at: null, hidden_at: null },
    ]);
  });

  it("counts the profile once it has a size, a state and a practice area", async () => {
    const firm = await newFirm("Profile Test LLP");
    await db.query("update public.workspaces set size = '2_10', states = '{NY}' where id = $1", [firm]);
    expect((await setupAs(OWNER, firm))[0]?.profile).toBe(false);
    await db.query("update public.workspaces set practice_areas = '{litigation}' where id = $1", [firm]);
    expect((await setupAs(OWNER, firm))[0]?.profile).toBe(true);
  });

  it("counts the brand once a kit is published, not while it is only a draft", async () => {
    const firm = await newFirm("Brand Test LLP");
    const kit = (stage: string) =>
      db.query(
        `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by)
         values ($1, $2, '#2457f5', 'inter', 'brand-test', 'Brand Test LLP', $3)`,
        [firm, stage, OWNER],
      );
    await kit("draft");
    expect((await setupAs(OWNER, firm))[0]?.brand).toBe(false);
    await kit("published");
    expect((await setupAs(OWNER, firm))[0]?.brand).toBe(true);
  });

  it("counts the data once the firm has a client", async () => {
    const firm = await newFirm("Data Test LLP");
    await db.query("insert into public.clients (workspace_id, name, kind, created_by) values ($1, 'Harbor Point LLC', 'organization', $2)", [
      firm,
      OWNER,
    ]);
    expect((await setupAs(OWNER, firm))[0]?.data).toBe(true);
  });

  it("stops counting a client once it is deleted (an undone import leaves nothing behind)", async () => {
    const firm = await newFirm("Undo Test LLP");
    const client = (
      await db.query<{ id: string }>(
        "insert into public.clients (workspace_id, name, kind, created_by) values ($1, 'Wrong Row LLC', 'organization', $2) returning id",
        [firm, OWNER],
      )
    ).rows[0]!.id;
    await db.query("update public.clients set deleted_at = now(), deleted_by = $2 where id = $1", [client, OWNER]);
    expect((await setupAs(OWNER, firm))[0]?.data).toBe(false);
  });

  it("counts the team once someone besides the owner is invited or joins", async () => {
    const invited = await newFirm("Invite Test LLP");
    await db.query("insert into public.member_invites (workspace_id, user_id, role, invited_by) values ($1, $2, 'staff', $3)", [
      invited,
      INVITEE,
      OWNER,
    ]);
    expect((await setupAs(OWNER, invited))[0]?.team).toBe(true);

    const joined = await newFirm("Join Test LLP");
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [joined, ATTORNEY]);
    expect((await setupAs(OWNER, joined))[0]?.team).toBe(true);
    expect((await setupAs(ATTORNEY, joined))[0]?.team).toBe(true);
  });

  it("tells a non-member and a personal workspace nothing", async () => {
    const firm = await newFirm("Private Test LLP");
    expect(await setupAs(OUTSIDER, firm)).toEqual([]);
    const personal = (
      await db.query<{ id: string }>("select id from public.workspaces where kind = 'personal' and created_by = $1", [OWNER])
    ).rows[0]!.id;
    expect(await setupAs(OWNER, personal)).toEqual([]);
  });

  it("the seeded firm counts as set up before, so its owner is never sent through it", async () => {
    const [row] = await setupAs(SEED.people.dana, SEED.firmId);
    expect(row?.started_at).not.toBeNull();
    expect(row?.profile).toBe(true);
  });
});

describe("opening setup and hiding the checklist", () => {
  it("an owner or admin sets them, without an audit line", async () => {
    const firm = await newFirm("Hidden Test LLP");
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin')", [firm, ADMIN]);
    const after = await asUser(db, ADMIN, async (tx) => {
      await tx.query("update public.workspaces set setup_started_at = now(), setup_hidden_at = now() where id = $1", [firm]);
      const lines = await tx.query("select 1 from public.audit_events where workspace_id = $1 and at >= now() and action like 'firm.%'", [firm]);
      return { row: (await tx.query<SetupRow>(SETUP, [firm])).rows[0], lines: lines.rows.length };
    });
    expect(after.row?.started_at).not.toBeNull();
    expect(after.row?.hidden_at).not.toBeNull();
    expect(after.lines).toBe(0);
  });

  it("an attorney's update changes nothing", async () => {
    const firm = await newFirm("Attorney Test LLP");
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, ATTORNEY]);
    const row = await asUser(db, ATTORNEY, async (tx) => {
      await tx.query("update public.workspaces set setup_hidden_at = now() where id = $1", [firm]);
      return (await tx.query<SetupRow>(SETUP, [firm])).rows[0];
    });
    expect(row?.hidden_at).toBeNull();
  });
});

describe.skipIf(ON_REAL_POSTGRES)("the backfill", () => {
  it("counts every firm that existed before as set up, so no existing owner is sent through it", async () => {
    const { db: old, applyRest } = await createTestDbBefore("20261224000800_firm_setup.sql");
    await createUser(old, OWNER, "rachel.lee@haleortiz.example");
    await old.query("insert into public.workspaces (kind, name, created_by) values ('org', 'Before Setup LLP', $1)", [OWNER]);
    await applyRest();
    const before = await old.query<{ kind: string; started: boolean }>(
      "select kind, setup_started_at is not null as started from public.workspaces where created_by = $1 order by kind::text",
      [OWNER],
    );
    expect(before.rows).toEqual([
      { kind: "org", started: true },
      { kind: "personal", started: false },
    ]);
    // A firm made after it starts unopened.
    const after = await old.query<{ started: boolean }>(
      "insert into public.workspaces (kind, name, created_by) values ('org', 'After Setup LLP', $1) returning setup_started_at is not null as started",
      [OWNER],
    );
    expect(after.rows[0]?.started).toBe(false);
    await old.close();
  }, 120_000);
});
