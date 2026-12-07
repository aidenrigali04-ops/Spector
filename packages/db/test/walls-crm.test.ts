import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createTestDbBefore, createUser, ON_REAL_POSTGRES, type TestPg } from "./harness";

// The shell's tables (people, parties, activities, tasks, pins, property history) and its views follow the
// applied walls: a walled matter, and a client whose only matter is walled, are invisible to the rest of the firm.
const OWNER = "00000000-0000-4000-8000-0000000000b1";
const TEAM = "00000000-0000-4000-8000-0000000000b2"; // attorney on the walled matter's team
const OTHER = "00000000-0000-4000-8000-0000000000b3"; // attorney in the firm, not on the team
const PARA = "00000000-0000-4000-8000-0000000000b4"; // paralegal in the firm

const CLIENT = "00000000-0000-4000-8000-00000000b0c1";
const MATTER = "00000000-0000-4000-8000-00000000b0a1";
const PERSON = "00000000-0000-4000-8000-00000000b0e1";
const NOTE = "00000000-0000-4000-8000-00000000b0f1";
const ADVERSE = "00000000-0000-4000-8000-00000000b0e2"; // a person with no client, a party only on the walled matter
const OPEN_CLIENT = "00000000-0000-4000-8000-00000000b0c2";
const OPEN_MATTER = "00000000-0000-4000-8000-00000000b0a2";
const SPARE_MATTER = "00000000-0000-4000-8000-00000000b0a3";

let db: TestPg;
let firm: string;
let openFirm: string; // a second firm, with nothing walled

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, OWNER, "owner@walls.example");
  await createUser(db, TEAM, "team@walls.example");
  await createUser(db, OTHER, "other@walls.example");
  await createUser(db, PARA, "para@walls.example");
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
  openFirm = (
    await db.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Open LLP', $1) returning id", [OWNER])
  ).rows[0]!.id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney')", [
    openFirm,
    PARA,
    OTHER,
  ]);
  await db.query("insert into public.people (id, workspace_id, first_name, last_name, created_by) values ($1, $2, 'Vera', 'Stone', $3)", [
    ADVERSE,
    firm,
    TEAM,
  ]);
  await db.query(
    "insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by) values ($1, $2, 'adverse_party', $3, $4)",
    [firm, MATTER, ADVERSE, TEAM],
  );
  await db.query("insert into public.clients (id, workspace_id, kind, name, created_by) values ($1, $2, 'organization', 'Open Bakery', $3)", [
    OPEN_CLIENT,
    openFirm,
    OWNER,
  ]);
  for (const [id, name] of [
    [OPEN_MATTER, "Bakery lease"],
    [SPARE_MATTER, "Bakery permits"],
  ] as const) {
    await db.query("insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, $4, 'open', $5)", [
      id,
      openFirm,
      OPEN_CLIENT,
      name,
      OWNER,
    ]);
  }
}, 60_000);

async function mailbox(ws: string, owner: string, address: string): Promise<string> {
  const box = (
    await db.query<{ id: string }>("insert into public.mailboxes (workspace_id, owner_id, address) values ($1, $2, $3) returning id", [ws, owner, address])
  ).rows[0]!.id;
  return (
    await db.query<{ id: string }>(
      "insert into public.mail_threads (mailbox_id, workspace_id, subject, last_message_at) values ($1, $2, 'Quiet term sheet', now()) returning id",
      [box, ws],
    )
  ).rows[0]!.id;
}

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));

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

describe("the audit log, email and people behind the walls", () => {
  it("a walled matter's moves, conflict checks and filed email are hidden from an owner off its team", async () => {
    const thread = await mailbox(firm, TEAM, "team@walls.example");
    // Each asUser rolls back, so the team's work and everyone's reading happen in one transaction.
    const seen = await asUser(db, TEAM, async (tx) => {
      await tx.query("select public.check_matter_conflicts($1)", [MATTER]);
      await tx.query("update public.matters set conflicts_status = 'cleared' where id = $1", [MATTER]);
      await tx.query("update public.matters set status = 'closed' where id = $1", [MATTER]);
      await tx.query("update public.mail_threads set matter_id = $1 where id = $2", [MATTER, thread]);
      const out: Record<string, string[]> = {};
      for (const [who, user] of [
        ["team", TEAM],
        ["owner", OWNER],
        ["other", OTHER],
      ] as const) {
        await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
        out[who] = (
          await tx.query<{ action: string }>(
            `select action from public.audit_events
             where workspace_id = $1 and (summary ilike '%quiet%' or detail::text ilike '%quiet%' or matter_id = $2 or client_id = $3)
             order by id`,
            [firm, MATTER, CLIENT],
          )
        ).rows.map((r) => r.action);
      }
      return out;
    });
    for (const action of ["matter.conflicts_checked", "matter.conflicts_cleared", "matter.status_changed", "mail.thread_filed"]) {
      expect(seen.team, action).toContain(action);
    }
    expect(seen.owner).toEqual([]);
    expect(seen.other).toEqual([]);
  });

  it("nobody files their email to a matter or client they can't read", async () => {
    const thread = await mailbox(firm, OTHER, "other@walls.example");
    const elsewhere = await mailbox(openFirm, OTHER, "other@open.example");
    expect(await code(asUser(db, OTHER, (tx) => tx.query("update public.mail_threads set matter_id = $1 where id = $2", [MATTER, thread])))).toBe("42501");
    expect(await code(asUser(db, OTHER, (tx) => tx.query("update public.mail_threads set client_id = $1 where id = $2", [CLIENT, thread])))).toBe("42501");
    expect(await code(asUser(db, OTHER, (tx) => tx.query("update public.mail_threads set matter_id = $1 where id = $2", [OPEN_MATTER, elsewhere])))).toBe("ok");
  });

  it("a person with no client who is a party only on a walled matter is behind its wall", async () => {
    const seen = (user: string) =>
      asUser(db, user, async (tx) => ({
        people: (await tx.query("select 1 from public.people where id = $1", [ADVERSE])).rows.length,
        index: (await tx.query("select 1 from public.person_index where id = $1", [ADVERSE])).rows.length,
      }));
    expect(await seen(TEAM)).toEqual({ people: 1, index: 1 });
    expect(await seen(OTHER)).toEqual({ people: 0, index: 0 });
    expect(await seen(OWNER)).toEqual({ people: 0, index: 0 });
  });

  it("a member can't write a sign-in line that says something else, or in someone else's name", async () => {
    const row = await asUser(db, TEAM, async (tx) =>
      (
        await tx.query<{ summary: string; actor_label: string; target_type: string | null; detail: unknown; now: boolean }>(
          `insert into public.audit_events (workspace_id, actor_id, action, summary, actor_label, target_type, target_id, detail, at)
           values ($1, $2, 'signed_in', 'Removed Jane', 'The Owner', 'member', 'x', '{"by":"forged"}', '2020-01-01')
           returning summary, actor_label, target_type, detail, at > now() - interval '1 minute' as now`,
          [firm, TEAM],
        )
      ).rows[0]!,
    );
    expect(row).toEqual({ summary: "Signed in", actor_label: "team", target_type: null, detail: {}, now: true });
  });
});

describe("a matter's lawyer's calls, and deleting it", () => {
  it("only attorneys, admins and owners clear conflicts or sign the engagement; anyone who reads the matter may search", async () => {
    // Each asUser rolls back: a step that needs a search runs one first, in the same transaction.
    const as = (user: string, ...steps: string[]) =>
      code(asUser(db, user, async (tx) => {
        for (const sql of steps) await tx.query(sql, [OPEN_MATTER]);
      }));
    const search = "select public.check_matter_conflicts($1)";
    expect(await as(PARA, search)).toBe("ok");
    expect(await as(PARA, search, "update public.matters set conflicts_status = 'cleared' where id = $1")).toBe("42501");
    expect(await as(PARA, search, "update public.matters set conflicts_status = 'conflict' where id = $1")).toBe("42501");
    // The search's marker is a setting anyone can set: it still lets a non-lawyer write only In review.
    const marked = "select set_config('spector.conflicts_search', '{\"queries\":[]}', true) where $1::uuid is not null";
    expect(await as(PARA, search, marked, "update public.matters set conflicts_status = 'cleared' where id = $1")).toBe("42501");
    expect(await as(PARA, marked, "update public.matters set conflicts_status = 'in_review' where id = $1")).toBe("ok");
    expect(await as(PARA, "update public.matters set engagement_status = 'signed' where id = $1")).toBe("42501");
    expect(await as(PARA, "update public.matters set engagement_status = 'sent' where id = $1")).toBe("ok");
    expect(
      await as(
        OTHER,
        search,
        "update public.matters set conflicts_status = 'cleared' where id = $1",
        "update public.matters set engagement_status = 'signed' where id = $1",
      ),
    ).toBe("ok");
  });

  it("deleting a matter is stamped with who did it and logged behind its wall", async () => {
    const got = await asUser(db, PARA, async (tx) => {
      await tx.query("update public.matters set deleted_at = now(), deleted_by = $1 where id = $2", [OWNER, SPARE_MATTER]);
      const m = await tx.query<{ deleted_by: string }>("select deleted_by from public.matters where id = $1", [SPARE_MATTER]);
      const log = await tx.query<{ action: string; actor_id: string; matter_id: string; summary: string }>(
        "select action, actor_id, matter_id, summary from public.audit_events where action = 'matter.deleted'",
      );
      return { deletedBy: m.rows[0]?.deleted_by, log: log.rows };
    });
    expect(got.deletedBy).toBe(PARA);
    expect(got.log).toEqual([
      { action: "matter.deleted", actor_id: PARA, matter_id: SPARE_MATTER, summary: expect.stringMatching(/^Deleted the matter Bakery permits/) },
    ]);
  });
});

describe("functions only the database calls", () => {
  it("refuse a member who calls them directly", async () => {
    const calls = [
      "select private.audit($1, 'client.renamed', 'Forged')",
      "select private.touch_client(gen_random_uuid(), now()) where $1::uuid is not null",
      "select private.touch_person(gen_random_uuid(), now()) where $1::uuid is not null",
      "select private.recompute_client_activity(gen_random_uuid()) where $1::uuid is not null",
      "select private.recompute_person_activity(gen_random_uuid()) where $1::uuid is not null",
      "select private.create_default_pipelines($1)",
    ];
    for (const sql of calls) expect(await code(asUser(db, OWNER, (tx) => tx.query(sql, [firm]))), sql).toBe("42501");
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
