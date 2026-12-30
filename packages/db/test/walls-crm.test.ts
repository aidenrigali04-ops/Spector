import { beforeAll, describe, expect, it } from "vitest";
import { allowSeveralFirms, asUser, createTestDb, createTestDbBefore, createUser, ON_REAL_POSTGRES, type TestPg, type TestTx } from "./harness";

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
  await allowSeveralFirms(db);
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

/** What a write answers, from inside a transaction that goes on after it. */
async function answer(tx: TestTx, write: () => Promise<unknown>): Promise<{ code: string; message: string }> {
  await tx.query("savepoint answer");
  try {
    await write();
  } catch (err) {
    await tx.query("rollback to savepoint answer");
    const { code, message } = err as { code?: string; message: string };
    return { code: code ?? "?", message };
  }
  await tx.query("release savepoint answer");
  return { code: "ok", message: "" };
}

describe("a firm's own properties behind the walls", () => {
  const STAGES = [
    { value: "loi", label: "LOI" },
    { value: "signed", label: "Signed" },
    { value: "closed", label: "Closed" },
  ];
  let trashed: string;

  // The team fills in the firm's properties on the walled matter, its client, the client's contact and the
  // person who is a party only on it. A deleted matter holds the third stage; no record holds LOI.
  beforeAll(async () => {
    for (const [object, key, label, type, options] of [
      ["client", "tier", "Tier", "choice", [{ value: "gold", label: "Gold" }]],
      ["client", "partner", "Partner", "person", []],
      ["person", "bar_number", "Bar number", "text", []],
      ["matter", "deal_stage", "Deal stage", "choice", STAGES],
    ] as const) {
      await db.query("insert into public.property_definitions (workspace_id, object, key, label, type, options) values ($1, $2, $3, $4, $5, $6)", [
        firm,
        object,
        key,
        label,
        type,
        JSON.stringify(options),
      ]);
    }
    // Kept, as asUser's work isn't: a transaction of the team's own, committed.
    await db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [TEAM]);
      for (const [object, id, property, value] of [
        ["client", CLIENT, "properties.tier", "gold"],
        ["person", PERSON, "properties.bar_number", "NY-0101"],
        ["person", ADVERSE, "properties.bar_number", "NY-0102"],
        ["matter", MATTER, "properties.deal_stage", "signed"],
      ] as const) {
        const r = (await tx.query<{ r: { saved: boolean } }>("select public.update_property($1, $2, $3, 'null', $4::jsonb) as r", [object, id, property, JSON.stringify(value)]))
          .rows[0]!.r;
        if (!r.saved) throw new Error(`${property} wasn't saved`);
      }
    });
    const gone = (
      await db.query<{ id: string }>("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Gone Corp', $2) returning id", [
        firm,
        OWNER,
      ])
    ).rows[0]!.id;
    trashed = (
      await db.query<{ id: string }>(
        `insert into public.matters (workspace_id, client_id, name, access, created_by, properties)
         values ($1, $2, 'Gone deal', 'open', $3, '{"deal_stage": "closed"}') returning id`,
        [firm, gone, OWNER],
      )
    ).rows[0]!.id;
    await db.query("update public.matters set deleted_at = now() where id = $1", [trashed]);
  });

  it("a walled record's values, its client's and its people's, are as hidden as the record, history included", async () => {
    const seen = (user: string) =>
      asUser(db, user, async (tx) => {
        const n = async (sql: string, params: unknown[]) => (await tx.query(sql, params)).rows.length;
        return {
          client: await n("select properties from public.clients where id = $1", [CLIENT]),
          clientIndex: await n("select properties from public.client_index where id = $1", [CLIENT]),
          people: await n("select properties from public.people where id = any($1)", [[PERSON, ADVERSE]]),
          personIndex: await n("select properties from public.person_index where id = any($1)", [[PERSON, ADVERSE]]),
          matter: await n("select properties from public.matters where id = $1", [MATTER]),
          matterIndex: await n("select properties from public.matter_index where id = $1", [MATTER]),
          history: await n("select 1 from public.property_changes where workspace_id = $1 and property like 'properties.%'", [firm]),
        };
      });
    expect(await seen(TEAM)).toEqual({ client: 1, clientIndex: 1, people: 2, personIndex: 2, matter: 1, matterIndex: 1, history: 4 });
    const none = { client: 0, clientIndex: 0, people: 0, personIndex: 0, matter: 0, matterIndex: 0, history: 0 };
    expect(await seen(OWNER)).toEqual(none);
    expect(await seen(OTHER)).toEqual(none);
  });

  it("editing a walled record's value answers as for a record that isn't there, and changes nothing", async () => {
    const NOBODY = "00000000-0000-4000-8000-00000000b0ff";
    const got = await asUser(db, OWNER, async (tx) => {
      const edit = async (object: string, id: string, property: string, value: string) =>
        (await tx.query<{ r: unknown }>("select public.update_property($1, $2, $3, 'null', $4::jsonb) as r", [object, id, property, JSON.stringify(value)])).rows[0]!
          .r;
      const out: Record<string, unknown[]> = {};
      for (const [object, id, property, value] of [
        ["client", CLIENT, "properties.tier", "gold"],
        ["person", ADVERSE, "properties.bar_number", "NY-9999"],
        ["matter", MATTER, "properties.deal_stage", "loi"],
      ] as const) {
        out[object] = [await edit(object, id, property, value), await edit(object, NOBODY, property, value)];
      }
      return out;
    });
    const missing = { saved: false, reason: "missing" };
    expect(got).toEqual({ client: [missing, missing], person: [missing, missing], matter: [missing, missing] });
    const kept = await asUser(db, TEAM, async (tx) => (await tx.query("select properties from public.matters where id = $1", [MATTER])).rows);
    expect(kept).toEqual([{ properties: { deal_stage: "signed" } }]);
  });

  it("archiving or removing an option answers the same whether a walled record, a deleted one or none holds it", async () => {
    const got = await asUser(db, OWNER, async (tx) => {
      const setOptions = (options: object[]) =>
        tx.query("update public.property_definitions set options = $2 where workspace_id = $1 and object = 'matter' and key = 'deal_stage'", [
          firm,
          JSON.stringify(options),
        ]);
      const out: Record<string, { archive: { code: string; message: string }; remove: { code: string; message: string } }> = {};
      for (const o of STAGES) {
        const archive = await answer(tx, () => setOptions(STAGES.map((s) => (s.value === o.value ? { ...s, archived: true } : s))));
        await setOptions(STAGES);
        const remove = await answer(tx, () => setOptions(STAGES.filter((s) => s.value !== o.value)));
        out[o.value] = { archive, remove: { ...remove, message: remove.message.replace(o.label, "X") } };
      }
      return out;
    });
    const same = { archive: { code: "ok", message: "" }, remove: { code: "23514", message: "Archive the option X instead of removing it." } };
    expect(got).toEqual({ loi: same, signed: same, closed: same });
  });

  it("a write into another firm is refused before anything of that firm is read", async () => {
    // Firm A's paralegal, who knows Walls LLP's id. Each try answers as row-level security does, whatever it names.
    const rls = (table: string) => ({ code: "42501", message: `new row violates row-level security policy for table "${table}"` });
    await db.query(
      "insert into public.property_definitions (workspace_id, object, key, label, type) select $1, 'person', 'filler_' || g, 'Filler ' || g, 'text' from generate_series(1, 99) g",
      [firm],
    );
    try {
      const got = await asUser(db, PARA, async (tx) => {
        const client = (properties: object) => () =>
          tx.query("insert into public.clients (workspace_id, kind, name, properties) values ($1, 'organization', 'Probe', $2)", [firm, JSON.stringify(properties)]);
        const person = (properties: object) => () =>
          tx.query("insert into public.people (workspace_id, first_name, last_name, properties) values ($1, 'Pro', 'Be', $2)", [firm, JSON.stringify(properties)]);
        const out = [];
        for (const write of [
          client({ guess: "x" }), // a key the firm doesn't have
          client({ tier: "x" }), // one it has, with a value it can't hold
          client({ tier: "gold" }), // one of its options
          client({ partner: OTHER }), // someone who works there
          client({ partner: PARA }), // someone who doesn't
          person({ bar_number: "NY-1" }),
        ]) {
          out.push(await answer(tx, write));
        }
        // Walls LLP has 100 live person properties now: the count isn't the answer either.
        const definition = await answer(tx, () =>
          tx.query("insert into public.property_definitions (workspace_id, object, key, label, type) values ($1, 'person', 'probe', 'Probe', 'text')", [firm]),
        );
        return { out, definition };
      });
      expect(got.out).toEqual([...Array(5).fill(rls("clients")), rls("people")]);
      expect(got.definition).toEqual(rls("property_definitions"));
      // The firm's own owner is held to the 100.
      const full = await asUser(db, OWNER, (tx) =>
        answer(tx, () =>
          tx.query("insert into public.property_definitions (workspace_id, object, key, label, type) values ($1, 'person', 'probe', 'Probe', 'text')", [firm]),
        ),
      );
      expect(full.code).toBe("23514");
    } finally {
      await db.query("delete from public.property_definitions where workspace_id = $1 and key like 'filler_%'", [firm]);
    }
  });
});
