import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createTestDbBefore, createUser, ON_REAL_POSTGRES, type TestPg } from "./harness";

// The shell's tables (people, parties, activities, tasks, pins, property history) and its views follow the
// applied walls: a walled matter, and a client whose only matter is walled, are invisible to the rest of the firm.
const OWNER = "00000000-0000-4000-8000-0000000000b1";
const TEAM = "00000000-0000-4000-8000-0000000000b2"; // attorney on the walled matter's team
const OTHER = "00000000-0000-4000-8000-0000000000b3"; // attorney in the firm, not on the team

const CLIENT = "00000000-0000-4000-8000-00000000b0c1";
const MATTER = "00000000-0000-4000-8000-00000000b0a1";
const PERSON = "00000000-0000-4000-8000-00000000b0e1";
const NOTE = "00000000-0000-4000-8000-00000000b0f1";

let db: TestPg;
let firm: string;

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, OWNER, "owner@walls.example");
  await createUser(db, TEAM, "team@walls.example");
  await createUser(db, OTHER, "other@walls.example");
  firm = (
    await db.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Walls LLP', $1) returning id", [OWNER])
  ).rows[0]!.id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney')", [
    firm,
    TEAM,
    OTHER,
  ]);
  await db.query("insert into public.clients (id, workspace_id, kind, name, created_by) values ($1, $2, 'organization', 'Quiet Holdings', $3)", [
    CLIENT,
    firm,
    TEAM,
  ]);
  await db.query(
    "insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, 'Quiet acquisition', 'walled', $4)",
    [MATTER, firm, CLIENT, TEAM],
  );
  await db.query(
    "insert into public.people (id, workspace_id, first_name, last_name, client_id, created_by) values ($1, $2, 'Wren', 'Hollis', $3, $4)",
    [PERSON, firm, CLIENT, TEAM],
  );
  await db.query(
    "insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, 'adverse_party', 'Loud Corp', $3)",
    [firm, MATTER, TEAM],
  );
  await db.query(
    "insert into public.activities (id, workspace_id, kind, matter_id, body, created_by) values ($1, $2, 'note', $3, 'Board meets Friday.', $4)",
    [NOTE, firm, MATTER, TEAM],
  );
  await db.query("insert into public.tasks (workspace_id, title, matter_id, assignee_id, created_by) values ($1, 'Draft the LOI', $2, $3, $3)", [
    firm,
    MATTER,
    TEAM,
  ]);
  await db.query("insert into public.record_pins (workspace_id, object, record_id, activity_id, pinned_by) values ($1, 'matter', $2, $3, $4)", [
    firm,
    MATTER,
    NOTE,
    TEAM,
  ]);
  await db.query("update public.clients set phone = '555-0100' where id = $1", [CLIENT]);
}, 60_000);

const TABLES = [
  "clients",
  "client_index",
  "matters",
  "matter_index",
  "people",
  "person_index",
  "matter_parties",
  "activities",
  "tasks",
  "record_pins",
  "property_changes",
] as const;

async function counts(user: string): Promise<Record<string, number>> {
  return asUser(db, user, async (tx) => {
    const out: Record<string, number> = {};
    for (const t of TABLES) {
      out[t] = (await tx.query<{ n: number }>(`select count(*)::int as n from public.${t} where workspace_id = $1`, [firm])).rows[0]!.n;
    }
    return out;
  });
}

describe("walls on the shell's records", () => {
  it("the team sees the walled matter's records; the rest of the firm sees none of them", async () => {
    const team = await counts(TEAM);
    const other = await counts(OTHER);
    for (const t of TABLES) {
      if (t === "property_changes") continue; // the phone change, if the client's history records it
      expect(team[t], t).toBeGreaterThan(0);
    }
    expect(Object.values(other).every((n) => n === 0), JSON.stringify(other)).toBe(true);
  });

  it("an owner who isn't on a walled matter's team doesn't see it either", async () => {
    const owner = await counts(OWNER);
    expect(owner.matters).toBe(0);
    expect(owner.activities).toBe(0);
    expect(owner.people).toBe(0);
  });

  it("nobody outside the team can add to the walled matter", async () => {
    await expect(
      asUser(db, OTHER, (tx) =>
        tx.query("insert into public.activities (workspace_id, kind, matter_id, body) values ($1, 'note', $2, 'x')", [firm, MATTER]),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      asUser(db, OTHER, (tx) => tx.query("insert into public.tasks (workspace_id, title, matter_id) values ($1, 'x', $2)", [firm, MATTER])),
    ).rejects.toThrow(/row-level security/);
  });

  it("the timeline and the conflict search show nothing of it outside the team", async () => {
    const seen = await asUser(db, OTHER, async (tx) => ({
      conflicts: (await tx.query("select * from public.conflict_search('Quiet', $1)", [firm])).rows.length,
      timeline: (await tx.query("select * from public.timeline(target_object => 'matter', target_id => $1)", [MATTER])).rows.length,
    }));
    expect(seen).toEqual({ conflicts: 0, timeline: 0 });
  });
});

describe.skipIf(ON_REAL_POSTGRES)("matters that existed before the shell's columns", () => {
  it("are numbered by year and opened", async () => {
    const { db: before, applyRest } = await createTestDbBefore("20261209000100_firm_groundwork.sql");
    await createUser(before, OWNER, "owner@walls.example");
    const ws = (
      await before.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Old LLP', $1) returning id", [OWNER])
    ).rows[0]!.id;
    const client = (
      await before.query<{ id: string }>(
        "insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Old Co', $2) returning id",
        [ws, OWNER],
      )
    ).rows[0]!.id;
    for (const name of ["First", "Second"]) {
      await before.query("insert into public.matters (workspace_id, client_id, name, created_by) values ($1, $2, $3, $4)", [ws, client, name, OWNER]);
    }
    await applyRest();
    const rows = await before.query<{ name: string; number: string; status: string; client_status: string }>(
      `select m.name, m.number, m.status::text as status, c.status::text as client_status
       from public.matters m join public.clients c on c.id = m.client_id where m.workspace_id = $1 order by m.number`,
      [ws],
    );
    expect(rows.rows.map((r) => r.status)).toEqual(["open", "open"]);
    expect(rows.rows.every((r) => /^\d{4}-\d{4}$/.test(r.number))).toBe(true);
    expect(new Set(rows.rows.map((r) => r.number)).size).toBe(2);
    expect(rows.rows[0]!.client_status).toBe("client");
    await before.close();
  }, 120_000);
});
