import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import {
  addToTeam,
  createClient,
  createMatter,
  getMatter,
  LAST_LEAD_COPY,
  listActivity,
  removeFromTeam,
  SEED,
  setMatterAccess,
  type MatterAccess,
  type SpectorDb,
} from "../src";
import { asUser, createTestDb, createUser, seedTestFirm, testSpectorDb } from "./harness";

// A second firm, built here, so owners and admins can be off a matter's team.
const FIRM = "0000f12a-0000-4000-8000-000000000001";
const OTHER_FIRM = "0000f12a-0000-4000-8000-000000000002";
const OWNER = "0000f12a-0000-4000-8000-0000000000a1";
const ADMIN = "0000f12a-0000-4000-8000-0000000000a2";
const LEAD = "0000f12a-0000-4000-8000-0000000000a3";
const TEAMMATE = "0000f12a-0000-4000-8000-0000000000a4";
const ATTORNEY = "0000f12a-0000-4000-8000-0000000000a5";
const STRANGER = "0000f12a-0000-4000-8000-0000000000a6";
const CLIENT = "0000f12a-0000-4000-8000-0000000000c1";
const MATTERS: Record<MatterAccess, string> = {
  open: "0000f12a-0000-4000-8000-0000000000d1",
  team: "0000f12a-0000-4000-8000-0000000000d2",
  walled: "0000f12a-0000-4000-8000-0000000000d3",
};

let pg: PGlite;
let db: SpectorDb;
const as = (userId: string) => ({ userId, firmId: FIRM });

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  for (const [id, email] of [
    [OWNER, "owner@example.com"],
    [ADMIN, "admin@example.com"],
    [LEAD, "lead@example.com"],
    [TEAMMATE, "teammate@example.com"],
    [ATTORNEY, "attorney@example.com"],
    [STRANGER, "stranger@example.com"],
  ] as const) {
    await createUser(pg, id, email);
  }
  await pg.query("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Test Firm LLP', $2)", [FIRM, OWNER]);
  await pg.query("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Elsewhere LLP', $2)", [OTHER_FIRM, STRANGER]);
  for (const [id, role] of [
    [ADMIN, "admin"],
    [LEAD, "attorney"],
    [TEAMMATE, "paralegal"],
    [ATTORNEY, "attorney"],
  ] as const) {
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, $3)", [FIRM, id, role]);
  }
  await pg.query("insert into public.clients (id, workspace_id, name, kind, created_by) values ($1, $2, 'Acme Test Co.', 'organization', $3)", [
    CLIENT,
    FIRM,
    LEAD,
  ]);
  for (const access of ["open", "team", "walled"] as const) {
    await pg.query(
      "insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, $4, $5, $6)",
      [MATTERS[access], FIRM, CLIENT, `Acme ${access} matter`, access, LEAD],
    );
    await pg.query("insert into public.matter_team (matter_id, user_id, role, added_by) values ($1, $2, 'member', $3)", [
      MATTERS[access],
      TEAMMATE,
      LEAD,
    ]);
  }
}, 60_000);

async function canRead(userId: string, matterId: string): Promise<boolean> {
  return asUser(pg, userId, async (tx) => {
    const r = await tx.query<{ ok: boolean }>("select private.can_read_matter($1) as ok", [matterId]);
    return r.rows[0]!.ok;
  });
}

async function canManage(userId: string, matterId: string): Promise<boolean> {
  return asUser(pg, userId, async (tx) => {
    const r = await tx.query<{ ok: boolean }>("select private.can_manage_matter($1) as ok", [matterId]);
    return r.rows[0]!.ok;
  });
}

describe("can_read_matter: the one rule", () => {
  const table: [who: string, id: string, open: boolean, team: boolean, walled: boolean][] = [
    ["on the team", TEAMMATE, true, true, true],
    ["the owner, off the team", OWNER, true, true, false],
    ["an admin, off the team", ADMIN, true, true, false],
    ["an attorney, off the team", ATTORNEY, true, false, false],
    ["a member of another firm", STRANGER, false, false, false],
  ];
  for (const [who, id, open, team, walled] of table) {
    it(`${who}: open ${open}, team ${team}, walled ${walled}`, async () => {
      expect(await canRead(id, MATTERS.open)).toBe(open);
      expect(await canRead(id, MATTERS.team)).toBe(team);
      expect(await canRead(id, MATTERS.walled)).toBe(walled);
    });
  }
});

describe("can_manage_matter", () => {
  it("is the team's lead, and the firm's owner where they can read", async () => {
    expect(await canManage(LEAD, MATTERS.team)).toBe(true);
    expect(await canManage(TEAMMATE, MATTERS.team)).toBe(false);
    expect(await canManage(OWNER, MATTERS.team)).toBe(true);
    expect(await canManage(OWNER, MATTERS.walled)).toBe(false);
  });
});

describe("teams", () => {
  it("the matter's creator is its lead", async () => {
    const m = await getMatter(db, as(LEAD), MATTERS.open);
    expect(m?.team.find((t) => t.userId === LEAD)?.teamRole).toBe("lead");
    expect(m?.canManage).toBe(true);
  });

  it("refuses removing or demoting the last lead", async () => {
    expect(await removeFromTeam(db, as(LEAD), MATTERS.open, LEAD)).toBe("last_lead");
    expect(await addToTeam(db, as(LEAD), MATTERS.open, LEAD, "member")).toBe("last_lead");
    await expect(pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [MATTERS.open, LEAD])).rejects.toThrow(
      LAST_LEAD_COPY,
    );
  });

  it("only a manager changes the team, and only with firm members", async () => {
    expect(await addToTeam(db, as(TEAMMATE), MATTERS.team, ATTORNEY)).toBe("not_allowed");
    expect(await addToTeam(db, as(LEAD), MATTERS.team, STRANGER)).toBe("not_allowed");
    expect(await addToTeam(db, as(LEAD), MATTERS.team, ATTORNEY)).toBe("ok");
    expect(await canRead(ATTORNEY, MATTERS.team)).toBe(true);
    expect(await removeFromTeam(db, as(LEAD), MATTERS.team, ATTORNEY)).toBe("ok");
    expect(await canRead(ATTORNEY, MATTERS.team)).toBe(false);
    const actions = (await listActivity(db, as(LEAD), MATTERS.team)).map((a) => a.action);
    expect(actions.slice(0, 2)).toEqual(["matter_team_removed", "matter_team_added"]);
  });
});

describe("access changes", () => {
  it("are recorded once, with from and to", async () => {
    const matter = await createMatter(db, as(LEAD), { name: "Acme access test", clientId: CLIENT, access: "team" });
    if (!("id" in matter)) throw new Error("not created");
    expect(await setMatterAccess(db, as(TEAMMATE), matter.id, "walled")).toBe("not_allowed");
    expect(await setMatterAccess(db, as(LEAD), matter.id, "walled")).toBe("ok");
    const rows = await pg.query<{ detail: unknown; actor_id: string }>(
      "select detail, actor_id from public.audit_events where matter_id = $1 and action = 'matter_access_changed'",
      [matter.id],
    );
    expect(rows.rows).toEqual([{ detail: { from: "team", to: "walled" }, actor_id: LEAD }]);
    const activity = await listActivity(db, as(LEAD), matter.id);
    expect(activity[0]).toMatchObject({ action: "matter_access_changed", actorName: "lead", detail: { from: "team", to: "walled" } });
    expect(activity.map((a) => a.action)).toContain("matter_created");
  });
});

describe("creating clients and matters", () => {
  const dana = { userId: SEED.people.dana, firmId: SEED.firmId };
  const priya = { userId: SEED.people.priya, firmId: SEED.firmId };
  const sam = { userId: SEED.people.sam, firmId: SEED.firmId };

  it("a paralegal may not create a client", async () => {
    expect(await createClient(db, priya, { name: "Priya's client", kind: "person" })).toEqual({ error: "not_allowed" });
  });

  it("a client's name is unique in the firm, whatever its case", async () => {
    expect(await createClient(db, dana, { name: "bellhaven marine supply inc.", kind: "organization" })).toEqual({ error: "name_taken" });
  });

  it("an attorney creates a client and a matter, and leads it", async () => {
    const client = await createClient(db, sam, { name: "Orchard Lane Bakery", kind: "organization" });
    if (!("id" in client)) throw new Error("not created");
    const matter = await createMatter(db, sam, { name: "Orchard Lane lease", clientId: client.id, access: "walled" });
    if (!("id" in matter)) throw new Error("not created");
    const detail = await getMatter(db, sam, matter.id);
    expect(detail).toMatchObject({ name: "Orchard Lane lease", clientName: "Orchard Lane Bakery", access: "walled", canManage: true });
    expect(detail?.team).toEqual([{ userId: SEED.people.sam, name: "Sam Reyes", role: "attorney", teamRole: "lead" }]);
    expect(await getMatter(db, dana, matter.id)).toBeNull();
  });

  it("a matter needs a client the person can see", async () => {
    expect(await createMatter(db, sam, { name: "Nowhere", clientId: CLIENT, access: "open" })).toEqual({ error: "no_client" });
    expect(await createMatter(db, priya, { name: "Nope", clientId: SEED.clients.bellhaven, access: "open" })).toEqual({
      error: "not_allowed",
    });
  });

  it("a matter cannot move to another client or firm", async () => {
    await expect(
      pg.query("update public.matters set client_id = $1 where id = $2", [SEED.clients.ridgeway, SEED.matters.contractDispute]),
    ).rejects.toThrow();
    await expect(
      pg.query("insert into public.matters (workspace_id, client_id, name, created_by) values ($1, $2, 'Cross', $3)", [
        FIRM,
        SEED.clients.bellhaven,
        LEAD,
      ]),
    ).rejects.toThrow(/not in workspace/);
  });
});

describe("filed checks", () => {
  it("the wall wins over authorship: a creator taken off the team no longer sees the check", async () => {
    const sam = SEED.people.sam;
    const runId = "0000f12a-0000-4000-8000-0000000000e1";
    await db.asMember(sam, (q) =>
      q.query(
        "insert into public.verification_runs (id, workspace_id, task, spector_model, created_by, document_name) values ($1, $2, 'cite_check', 'auto', $3, 'Draft brief.docx')",
        [runId, SEED.firmId, sam],
      ),
    );
    await db.asMember(sam, (q) => q.query("update public.verification_runs set matter_id = $1 where id = $2", [SEED.matters.ridgewayAcquisition, runId]));
    const filed = await pg.query<{ action: string; detail: unknown; actor_id: string }>(
      "select action, detail, actor_id from public.audit_events where run_id = $1",
      [runId],
    );
    expect(filed.rows).toEqual([{ action: "check_filed", detail: { document_name: "Draft brief.docx" }, actor_id: sam }]);
    const seen = () => db.asMember(sam, (q) => q.query("select id from public.verification_runs where id = $1", [runId]));
    expect((await seen()).rows).toHaveLength(1);

    const dana = { userId: SEED.people.dana, firmId: SEED.firmId };
    expect(await removeFromTeam(db, dana, SEED.matters.ridgewayAcquisition, sam)).toBe("ok");
    expect((await seen()).rows).toHaveLength(0);
    expect(await addToTeam(db, dana, SEED.matters.ridgewayAcquisition, sam)).toBe("ok");
  });

  it("an unfiled check is visible only to the person who ran it", async () => {
    const runId = "0000f12a-0000-4000-8000-0000000000e2";
    await db.asMember(SEED.people.priya, (q) =>
      q.query("insert into public.verification_runs (id, workspace_id, task, spector_model, created_by) values ($1, $2, 'cite_check', 'auto', $3)", [
        runId,
        SEED.firmId,
        SEED.people.priya,
      ]),
    );
    for (const other of [SEED.people.dana, SEED.people.sam]) {
      const r = await db.asMember(other, (q) => q.query("select id from public.verification_runs where id = $1", [runId]));
      expect(r.rows).toHaveLength(0);
    }
  });

  it("a check cannot be filed to a matter in another firm", async () => {
    const runId = "0000f12a-0000-4000-8000-0000000000e3";
    await pg.query("insert into public.verification_runs (id, workspace_id, task, spector_model, created_by) values ($1, $2, 'cite_check', 'auto', $3)", [
      runId,
      SEED.firmId,
      SEED.people.dana,
    ]);
    await expect(pg.query("update public.verification_runs set matter_id = $1 where id = $2", [MATTERS.open, runId])).rejects.toThrow(
      /not in workspace/,
    );
  });
});

describe("fix round 1: every team and filing change is on the trail", () => {
  const trail = (matterId: string, action: string) =>
    pg.query<{ detail: Record<string, unknown>; subject_user_id: string | null; run_id: string | null; actor_id: string }>(
      "select detail, subject_user_id, run_id, actor_id from public.audit_events where matter_id = $1 and action = $2 order by id",
      [matterId, action],
    );

  it("a team role change through addToTeam leaves a row with from and to", async () => {
    expect(await addToTeam(db, as(LEAD), MATTERS.open, TEAMMATE, "lead")).toBe("ok");
    expect(await addToTeam(db, as(LEAD), MATTERS.open, TEAMMATE, "member")).toBe("ok");
    const rows = await trail(MATTERS.open, "matter_team_role_changed");
    expect(rows.rows.map((r) => [r.subject_user_id, r.detail, r.actor_id])).toEqual([
      [TEAMMATE, { from: "member", to: "lead" }, LEAD],
      [TEAMMATE, { from: "lead", to: "member" }, LEAD],
    ]);
  });

  it("a team row never moves to another person or matter", async () => {
    await expect(
      db.asMember(LEAD, (q) =>
        q.query("update public.matter_team set user_id = $1 where matter_id = $2 and user_id = $3", [ATTORNEY, MATTERS.team, TEAMMATE]),
      ),
    ).rejects.toThrow(/cannot move/);
  });

  it("a check filed when it is created, taken out, and moved is on each matter's own trail", async () => {
    const sam = SEED.people.sam;
    const runId = "0000f12a-0000-4000-8000-0000000000f1";
    const { contractDispute, ridgewayAcquisition } = SEED.matters;
    await db.asMember(sam, (q) =>
      q.query(
        "insert into public.verification_runs (id, workspace_id, task, spector_model, created_by, document_name, matter_id) values ($1, $2, 'cite_check', 'auto', $3, 'Filed at start.docx', $4)",
        [runId, SEED.firmId, sam, ridgewayAcquisition],
      ),
    );
    expect((await trail(ridgewayAcquisition, "check_filed")).rows.filter((r) => r.run_id === runId)).toEqual([
      { detail: { document_name: "Filed at start.docx" }, subject_user_id: null, run_id: runId, actor_id: sam },
    ]);

    // Moved from the walled matter to the open one: the open matter's trail names no other matter.
    await db.asMember(sam, (q) => q.query("update public.verification_runs set matter_id = $1 where id = $2", [contractDispute, runId]));
    const moved = (await trail(contractDispute, "check_filed")).rows.filter((r) => r.run_id === runId);
    expect(moved).toEqual([{ detail: { document_name: "Filed at start.docx" }, subject_user_id: null, run_id: runId, actor_id: sam }]);
    expect(JSON.stringify(moved)).not.toContain(ridgewayAcquisition);
    expect((await trail(ridgewayAcquisition, "check_unfiled")).rows.filter((r) => r.run_id === runId)).toHaveLength(1);

    await db.asMember(sam, (q) => q.query("update public.verification_runs set matter_id = null where id = $1", [runId]));
    expect((await trail(contractDispute, "check_unfiled")).rows.filter((r) => r.run_id === runId)).toEqual([
      { detail: { document_name: "Filed at start.docx" }, subject_user_id: null, run_id: runId, actor_id: sam },
    ]);
  });
});

describe("fix round 1: no walled name or id confirms anything", () => {
  const OFF_TEAM = "0000f12a-0000-4000-8000-0000000000b1";

  beforeAll(async () => {
    await createUser(pg, OFF_TEAM, "offteam@example.com");
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [SEED.firmId, OFF_TEAM]);
  });

  it("an attorney off the Ridgeway team creates a client with Ridgeway's name, with no hint", async () => {
    const dana = { userId: SEED.people.dana, firmId: SEED.firmId };
    expect(await createClient(db, dana, { name: "ridgeway holdings llc", kind: "organization" })).toEqual({ error: "name_taken" });
    const made = await createClient(db, { userId: OFF_TEAM, firmId: SEED.firmId }, { name: "ridgeway holdings llc", kind: "organization" });
    expect(made).toEqual({ id: expect.any(String) });
  });

  it("a matter under a hidden client fails exactly like one under a client that doesn't exist", async () => {
    const missing = "0000f12a-0000-4000-8000-00000000dead";
    const attempt = async (clientId: string) => {
      try {
        await db.asMember(OFF_TEAM, (q) =>
          q.query("insert into public.matters (workspace_id, client_id, name, created_by) values ($1, $2, 'Probe', $3)", [
            SEED.firmId,
            clientId,
            OFF_TEAM,
          ]),
        );
        return "created";
      } catch (err) {
        const e = err as { code?: string; message: string };
        return `${e.code}:${e.message.replace(clientId, "<id>")}`;
      }
    };
    const hidden = await attempt(SEED.clients.ridgeway);
    expect(hidden).not.toBe("created");
    expect(hidden).toBe(await attempt(missing));
  });
});

describe("fix round 1: run events and session rows", () => {
  it("members cannot append events to a check, their own or anyone else's", async () => {
    const runId = "0000f12a-0000-4000-8000-0000000000f2";
    const priya = SEED.people.priya;
    await db.asMember(priya, (q) =>
      q.query("insert into public.verification_runs (id, workspace_id, task, spector_model, created_by) values ($1, $2, 'cite_check', 'auto', $3)", [
        runId,
        SEED.firmId,
        priya,
      ]),
    );
    for (const who of [SEED.people.sam, priya]) {
      await expect(
        db.asMember(who, (q) =>
          q.query("insert into public.run_events (run_id, workspace_id, seq, type, payload) values ($1, $2, 0, 'run_started', '{}')", [
            runId,
            SEED.firmId,
          ]),
        ),
      ).rejects.toThrow(/row-level security/);
    }
  });

  it("the server sets a sign-in row's time, and it carries no detail", async () => {
    const priya = SEED.people.priya;
    const r = await db.asMember(priya, (q) =>
      q.query<{ at: Date; detail: unknown }>(
        `insert into public.audit_events (workspace_id, actor_id, action, at, detail)
         values ($1, $2, 'signed_in', '2000-01-01T00:00:00Z', '{"from":"forged"}') returning at, detail`,
        [SEED.firmId, priya],
      ),
    );
    expect(new Date(r.rows[0]!.at).getUTCFullYear()).toBeGreaterThan(2000);
    expect(r.rows[0]!.detail).toEqual({});
  });
});
