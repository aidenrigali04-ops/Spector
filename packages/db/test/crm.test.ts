import { fold } from "@spector/core";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, type TestPg, type TestTx, createTestDb, createUser } from "./harness";

/*
 * M1 Clients and matters, slice 1: client properties, people, matter parties, activities, tasks,
 * property history, the client index and the conflict search. Hale & Ortiz LLP is synthetic; every
 * name and address is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000a1"; // owner
const MARCUS = "00000000-0000-4000-8000-0000000000a2"; // admin
const PRIYA = "00000000-0000-4000-8000-0000000000a3"; // attorney
const OUTSIDER = "00000000-0000-4000-8000-0000000000ff"; // owner of another firm

let db: TestPg;
let firm: string;
let otherFirm: string;
let acme: string;
let greer: string;
let lopez: string;
let jose: string;
let pemberton: string;
let gone: string;
let smith: string;
let smithVJones: string;
let robertJones: string;
let jordan: string;
let mailbox: string;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const r = await db.query<T>(sql, params);
  return r.rows[0]!;
}

const id = async (sql: string, params: unknown[]) => (await one<{ id: string }>(sql, params)).id;

async function client(ws: string, kind: string, name: string, status: string): Promise<string> {
  return id(
    "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, $2, $3, $4, $5) returning id",
    [ws, kind, name, status, ws === firm ? RACHEL : OUTSIDER],
  );
}

beforeAll(async () => {
  db = await createTestDb();
  // These suites test firm-wide records, so their matters are open to the firm. Walls on the
  // new tables are tested in walls-crm.test.ts.
  await db.query("alter table public.matters alter column access set default 'open'");
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, MARCUS, "marcus.ortiz@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, OUTSIDER, "sam@otherfirm.example");
  await db.query("update public.profiles set display_name = 'Rachel Lee' where id = $1", [RACHEL]);
  await db.query("update public.profiles set display_name = 'Marcus Ortiz' where id = $1", [MARCUS]);

  // As the server: two firms, their people, clients, matters, parties and Rachel's mailbox.
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [
    RACHEL,
  ]);
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'attorney')",
    [firm, MARCUS, PRIYA],
  );
  otherFirm = await id(
    "insert into public.workspaces (kind, name, created_by) values ('org', 'Other Firm PLLC', $1) returning id",
    [OUTSIDER],
  );

  acme = await client(firm, "organization", "Acme Corp", "client");
  await db.query(
    `update public.clients set responsible_id = $2, originating_id = $3, practice_area = 'Commercial',
       domain = 'acme.example', email = 'jordan.park@acme.example', phone = '(212) 555-0142'
     where id = $1`,
    [acme, RACHEL, MARCUS],
  );
  greer = await client(firm, "person", "Helen Greer", "client");
  lopez = await client(firm, "person", "Maria Lopez", "lead");
  jose = await client(firm, "person", "José Álvarez", "client");
  pemberton = await client(firm, "organization", "Pemberton Supply Co.", "former");
  gone = await client(firm, "organization", "Removed Holdings LLC", "client");
  await db.query("update public.clients set deleted_at = now(), deleted_by = $2 where id = $1", [gone, RACHEL]);
  smith = await client(firm, "organization", "Smith Dental Group PLLC", "client");
  await client(otherFirm, "organization", "Jones Family Trust", "client");

  const matter = (clientId: string, number: string, name: string, status: string) =>
    id(
      `insert into public.matters (workspace_id, client_id, number, name, status, lead_id, created_by, conflicts_status, conflicts_checked_at, engagement_status)
       values ($1, $2, $3, $4, $5, $6, $6, $7, $8, $9) returning id`,
      [firm, clientId, number, name, status, RACHEL, ...(status === "intake" ? ["not_started", null, "not_sent"] : ["cleared", "2026-12-01T15:00:00Z", "signed"])],
    );
  await matter(acme, "1001.009", "Office lease renewal", "open");
  await matter(acme, "1001.014", "Vendor NDA", "open");
  await matter(lopez, "1042.001", "Employment claim", "intake");
  smithVJones = await matter(smith, "1018.003", "Smith v. Jones", "open");

  jordan = await id(
    `insert into public.people (workspace_id, first_name, last_name, title, client_id, client_roles, created_by)
     values ($1, 'Jordan', 'Park', 'General counsel', $2, '{billing_contact}', $3) returning id`,
    [firm, acme, RACHEL],
  );
  robertJones = await id(
    "insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Robert', 'Jones', $2) returning id",
    [firm, RACHEL],
  );
  await db.query(
    `insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by)
     values ($1, $2, 'adverse_party', $3, $4)`,
    [firm, smithVJones, robertJones, RACHEL],
  );
  await db.query(
    `insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by)
     values ($1, $2, 'related_party', 'Jones Holdings LLC', $3)`,
    [firm, smithVJones, RACHEL],
  );

  // An overdue task, a done one and a future one on Acme.
  await db.query(
    `insert into public.tasks (workspace_id, title, due_at, assignee_id, client_id, created_by, completed_at)
     values ($1, 'Send the signed NDA', now() - interval '1 day', $2, $3, $2, null),
            ($1, 'Book the kickoff room', now() - interval '3 days', $2, $3, $2, now()),
            ($1, 'Review the lease counter', now() + interval '5 days', $2, $3, $2, null)`,
    [firm, RACHEL, acme],
  );

  // Rachel's mailbox: a client email filed to Greer, unanswered for three days.
  mailbox = await id(
    "insert into public.mailboxes (workspace_id, owner_id, address) values ($1, $2, 'rachel.lee@haleortiz.example') returning id",
    [firm, RACHEL],
  );
  const thread = await id(
    `insert into public.mail_threads (mailbox_id, workspace_id, subject, client_id, last_message_at)
     values ($1, $2, 'Signing on the 18th', $3, now() - interval '3 days') returning id`,
    [mailbox, firm, greer],
  );
  await db.query(
    `insert into public.mail_messages (thread_id, workspace_id, direction, from_address, sent_at, body_text)
     values ($1, $2, 'inbound', 'hgreer@mail.example', now() - interval '3 days', 'Can we move the signing?')`,
    [thread, firm],
  );
}, 60_000);

describe("client properties", () => {
  it("a member reads the firm's clients with their new properties, and another firm sees none", async () => {
    const seen = await asUser(db, PRIYA, (tx) =>
      tx.query<{ status: string; responsible_id: string; originating_id: string; practice_area: string; domain: string }>(
        "select status, responsible_id, originating_id, practice_area, domain from public.clients where id = $1",
        [acme],
      ),
    );
    expect(seen.rows[0]).toEqual({
      status: "client",
      responsible_id: RACHEL,
      originating_id: MARCUS,
      practice_area: "Commercial",
      domain: "acme.example",
    });

    const outsider = await asUser(db, OUTSIDER, (tx) =>
      tx.query<{ n: number }>(
        "select (select count(*) from public.clients where workspace_id = $1)::int + (select count(*) from public.client_index where workspace_id = $1)::int as n",
        [firm],
      ),
    );
    expect(outsider.rows[0]!.n).toBe(0);
  });

  it("a new client starts as a lead", async () => {
    // No RETURNING: a new client's read wall looks the row up, and the insert can't see itself yet.
    const r = await asUser(db, PRIYA, async (tx) => {
      const id = "00000000-0000-4000-8000-00000000c0b1";
      await tx.query("insert into public.clients (id, workspace_id, kind, name, created_by) values ($1, $2, 'organization', 'Bluefin Cafe', $3)", [
        id,
        firm,
        PRIYA,
      ]);
      return tx.query<{ status: string }>("select status from public.clients where id = $1", [id]);
    });
    expect(r.rows[0]!.status).toBe("lead");
  });

  it("a lead that becomes a client is a client since the firm's today; a returning former client gets no invented date", async () => {
    // Kiritimati and Pago Pago are 25 hours apart, so their dates always differ: a date taken from
    // any one clock, the server's included, fails one of them.
    for (const timezone of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
      await db.query("update public.workspaces set timezone = $2 where id = $1", [otherFirm, timezone]);
      const lead = await client(otherFirm, "organization", `Tidewater Supply (${timezone})`, "lead");
      const r = await one<{ since: string; today: string }>(
        `update public.clients set status = 'client' where id = $1
         returning client_since::text as since, (now() at time zone $2)::date::text as today`,
        [lead, timezone],
      );
      expect(r.since).toBe(r.today);
    }

    // Imported as a former client without a date: coming back doesn't make them a client since today.
    const returning = await client(firm, "organization", "Northwind Traders", "former");
    const back = await one<{ since: string | null }>(
      "update public.clients set status = 'client' where id = $1 returning client_since::text as since",
      [returning],
    );
    expect(back.since).toBeNull();
  });

  it("the responsible attorney must be a member of the firm", async () => {
    await expect(
      asUser(db, RACHEL, (tx) => tx.query("update public.clients set responsible_id = $2 where id = $1", [acme, OUTSIDER])),
    ).rejects.toThrow(/foreign key/);
  });
});

describe("the client index", () => {
  it("client_index counts open and intake matters and overdue tasks, and leaves out deleted clients", async () => {
    const rows = await asUser(db, MARCUS, (tx) =>
      tx.query<{
        id: string;
        responsible_name: string | null;
        open_matters: number;
        intake_matters: number;
        overdue_tasks: number;
        matter_numbers: string;
      }>(
        `select id, responsible_name, open_matters::int, intake_matters::int, overdue_tasks::int, matter_numbers
         from public.client_index where workspace_id = $1`,
        [firm],
      ),
    );
    const byId = new Map(rows.rows.map((r) => [r.id, r]));
    expect(byId.get(acme)).toMatchObject({ responsible_name: "Rachel Lee", open_matters: 2, intake_matters: 0, overdue_tasks: 1 });
    expect(byId.get(acme)!.matter_numbers).toContain("1001.009");
    expect(byId.get(lopez)).toMatchObject({ open_matters: 0, intake_matters: 1 });
    expect(byId.has(gone)).toBe(false);
  });

  it("an email from a client unanswered for two days needs the mailbox owner's attention, and only theirs", async () => {
    const count = (user: string) =>
      asUser(db, user, (tx) =>
        tx.query<{ n: number }>("select unanswered_emails::int as n from public.client_index where id = $1", [greer]),
      );
    expect((await count(RACHEL)).rows[0]!.n).toBe(1);
    expect((await count(MARCUS)).rows[0]!.n).toBe(0);
  });

  it("a client email a colleague has answered doesn't need attention, even when the reply came to the owner as a copy", async () => {
    const r = await asUser(db, RACHEL, async (tx) => {
      // As the server: Priya answered Helen and copied Rachel, so in Rachel's mailbox the reply is inbound.
      await tx.exec("reset role");
      await tx.query(
        `insert into public.mail_messages (thread_id, workspace_id, direction, from_address, sent_at, body_text)
         select id, workspace_id, 'inbound', 'Priya.Shah@haleortiz.example', now() - interval '2 days 20 hours', 'The 21st works.'
         from public.mail_threads where client_id = $1`,
        [greer],
      );
      await tx.exec("set local role authenticated");
      return tx.query<{ n: number }>("select unanswered_emails::int as n from public.client_index where id = $1", [greer]);
    });
    expect(r.rows[0]!.n).toBe(0);
  });

  it("whether an address is a colleague's is only answered for the asker's own firm", async () => {
    const ask = (user: string, address: string) =>
      asUser(db, user, (tx) => tx.query<{ yes: boolean }>("select private.is_firm_address($1, $2) as yes", [firm, address]));
    expect((await ask(MARCUS, "priya.shah@haleortiz.example")).rows[0]!.yes).toBe(true);
    expect((await ask(MARCUS, " Rachel.Lee@HaleOrtiz.example ")).rows[0]!.yes).toBe(true);
    expect((await ask(MARCUS, "hgreer@mail.example")).rows[0]!.yes).toBe(false);
    expect((await ask(OUTSIDER, "priya.shah@haleortiz.example")).rows[0]!.yes).toBe(false);
  });

  it("search_text folds case and accents: 'jose' matches José Álvarez", async () => {
    const found = await asUser(db, PRIYA, (tx) =>
      tx.query<{ name: string }>("select name from public.client_index where search_text like '%jose alvarez%'"),
    );
    expect(found.rows.map((r) => r.name)).toEqual(["José Álvarez"]);

    const phone = await asUser(db, PRIYA, (tx) =>
      tx.query<{ name: string }>("select name from public.client_index where search_text like '%5550142%'"),
    );
    expect(phone.rows.map((r) => r.name)).toEqual(["Acme Corp"]);
  });

  // Names in the scripts people write them in. Outside Latin, lower() follows the database's locale:
  // a capital Σ ending a word is the one place TestPg's (C.UTF-8) and the hosted database's (ICU)
  // differ, so it isn't among them. ICU folds it as the app does.
  const NAMES = [
    "José ÁLVAREZ",
    "Zoë Brontë",
    "Nguyễn Thị Ánh",
    "Šimić-Çelik",
    "Øyvind Æsir",
    "Andrés İnci",
    "Андрей Йорк",
    "Фёдор Ёлкин",
    "김민준",
    "Άθηνα Παπαδοπούλου",
    "ガルシア",
    "प्रिया शर्मा",
    "Zoë Чен",
  ];

  it("private.fold folds exactly as the app's fold does, in every script", async () => {
    for (const name of NAMES) {
      expect((await one<{ f: string }>("select private.fold($1) as f", [name])).f, name).toBe(fold(name));
    }
  });

  it("finds a client by its whole name in any script, searched as the app folds it", async () => {
    const names = ["Андрей Петров", "김민준", "Άθηνα Παπαδοπούλου", "ガルシア商事", "प्रिया शर्मा"];
    const found = await asUser(db, PRIYA, async (tx) => {
      const hits: string[] = [];
      for (const name of names) {
        await tx.query("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'person', $2, 'client', $3)", [firm, name, PRIYA]);
        const hit = await tx.query<{ name: string }>("select name from public.client_index where search_text like '%' || $1 || '%'", [fold(name)]);
        hits.push(...hit.rows.map((r) => r.name));
      }
      return hits;
    });
    expect(found).toEqual(names);
  });
});

describe("last activity", () => {
  it("logging a call, filing an email thread and completing a task each move the client's last activity", async () => {
    await db.query("update public.clients set last_activity_at = '2026-11-01T12:00:00Z' where id = $1", [smith]);
    const last = (tx: TestTx) =>
      tx
        .query<{ at: string }>("select last_activity_at::text as at from public.clients where id = $1", [smith])
        .then((r) => r.rows[0]!.at);

    await asUser(db, RACHEL, async (tx) => {
      await tx.query(
        `insert into public.activities (workspace_id, kind, matter_id, occurred_at, title)
         values ($1, 'call', $2, '2026-12-01T15:00:00Z', 'Call with opposing counsel')`,
        [firm, smithVJones],
      );
      expect(await last(tx)).toMatch(/^2026-12-01 15:00:00/);

      // An older call doesn't move it back.
      await tx.query(
        "insert into public.activities (workspace_id, kind, client_id, occurred_at) values ($1, 'note', $2, '2026-11-15T12:00:00Z')",
        [firm, smith],
      );
      expect(await last(tx)).toMatch(/^2026-12-01 15:00:00/);
    });

    await db.query("update public.clients set last_activity_at = '2026-11-01T12:00:00Z' where id = $1", [smith]);
    const unfiled = await id(
      `insert into public.mail_threads (mailbox_id, workspace_id, subject, last_message_at)
       values ($1, $2, 'Opposition brief', '2026-12-03T14:00:00Z') returning id`,
      [mailbox, firm],
    );
    await asUser(db, RACHEL, async (tx) => {
      await tx.query("update public.mail_threads set client_id = $2 where id = $1", [unfiled, smith]);
      expect(await last(tx)).toMatch(/^2026-12-03 14:00:00/);
    });

    await asUser(db, RACHEL, async (tx) => {
      const task = await tx.query<{ id: string }>(
        "insert into public.tasks (workspace_id, title, client_id) values ($1, 'File the reply', $2) returning id",
        [firm, smith],
      );
      await tx.query("update public.tasks set completed_at = now() where id = $1", [task.rows[0]!.id]);
      const done = await tx.query<{ completed_by: string }>("select completed_by from public.tasks where id = $1", [
        task.rows[0]!.id,
      ]);
      expect(done.rows[0]!.completed_by).toBe(RACHEL);
      const fresh = await tx.query<{ recent: boolean }>(
        "select last_activity_at > now() - interval '1 minute' as recent from public.clients where id = $1",
        [smith],
      );
      expect(fresh.rows[0]!.recent).toBe(true);
    });
  });

  it("logging activity doesn't count as someone editing the client", async () => {
    const before = await one<{ at: string }>("select updated_at::text as at from public.clients where id = $1", [greer]);
    await db.query(
      "insert into public.activities (workspace_id, kind, client_id, created_by) values ($1, 'note', $2, $3)",
      [firm, greer, RACHEL],
    );
    const after = await one<{ at: string }>("select updated_at::text as at from public.clients where id = $1", [greer]);
    expect(after.at).toBe(before.at);
  });
});

describe("property history", () => {
  it("changing a client's status records who changed it and both values; history can't be edited or deleted, the server included", async () => {
    const history = await asUser(db, MARCUS, async (tx) => {
      await tx.query("update public.clients set status = 'former' where id = $1", [pemberton]);
      await tx.query(`update public.clients set properties = properties || '{"referral": "Bar association"}' where id = $1`, [
        pemberton,
      ]);
      return tx.query<{ property: string; old_value: unknown; new_value: unknown; changed_by: string; source: string }>(
        `select property, old_value, new_value, changed_by, source from public.property_changes
         where record_id = $1 order by id`,
        [pemberton],
      );
    });
    // status was already 'former': no change, no row. The new property is one row.
    expect(history.rows).toEqual([
      { property: "properties.referral", old_value: null, new_value: "Bar association", changed_by: MARCUS, source: "app" },
    ]);

    const status = await asUser(db, MARCUS, async (tx) => {
      await tx.query("update public.clients set status = 'client' where id = $1", [pemberton]);
      return tx.query<{ property: string; old_value: unknown; new_value: unknown; changed_by: string }>(
        "select property, old_value, new_value, changed_by from public.property_changes where record_id = $1 and object = 'client'",
        [pemberton],
      );
    });
    expect(status.rows).toEqual([{ property: "status", old_value: "former", new_value: "client", changed_by: MARCUS }]);

    await db.query("update public.clients set name = 'Pemberton Supply Company' where id = $1", [pemberton]);
    await expect(db.query("update public.property_changes set new_value = '\"tampered\"'")).rejects.toThrow(/append-only/);
    await expect(db.query("delete from public.property_changes")).rejects.toThrow(/append-only/);
    await expect(
      asUser(db, MARCUS, (tx) => tx.query("delete from public.property_changes where record_id = $1", [pemberton])),
    ).rejects.toThrow();
  });

  it("an import marks its changes as the import's", async () => {
    const r = await asUser(db, RACHEL, async (tx) => {
      await tx.query("select set_config('spector.change_source', 'import', true)");
      await tx.query("update public.clients set industry = 'Dental' where id = $1", [smith]);
      return tx.query<{ source: string }>(
        "select source from public.property_changes where record_id = $1 and property = 'industry'",
        [smith],
      );
    });
    expect(r.rows).toEqual([{ source: "import" }]);
  });
});

describe("people, activities and tasks", () => {
  it("people, activities and tasks belong to members only, and are created as the caller", async () => {
    const outsider = await asUser(db, OUTSIDER, (tx) =>
      tx.query<{ n: number }>(
        `select (select count(*) from public.people where workspace_id = $1)
              + (select count(*) from public.activities where workspace_id = $1)
              + (select count(*) from public.tasks where workspace_id = $1)
              + (select count(*) from public.matter_parties where workspace_id = $1) as n`,
        [firm],
      ),
    );
    expect(Number(outsider.rows[0]!.n)).toBe(0);

    await expect(
      asUser(db, OUTSIDER, (tx) =>
        tx.query("insert into public.people (workspace_id, first_name) values ($1, 'Mallory')", [firm]),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      asUser(db, PRIYA, (tx) =>
        tx.query("insert into public.activities (workspace_id, kind, client_id, created_by) values ($1, 'note', $2, $3)", [
          firm,
          acme,
          RACHEL,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);

    const mine = await asUser(db, PRIYA, (tx) =>
      tx.query<{ created_by: string; assignee_id: string }>(
        "insert into public.tasks (workspace_id, title, client_id) values ($1, 'Call Jordan back', $2) returning created_by, assignee_id",
        [firm, acme],
      ),
    );
    expect(mine.rows[0]).toEqual({ created_by: PRIYA, assignee_id: PRIYA });
  });

  it("a note about a person or a matter lands on their client", async () => {
    const r = await asUser(db, PRIYA, async (tx) => {
      await tx.query("insert into public.activities (workspace_id, kind, person_id, body) values ($1, 'note', $2, 'Prefers email')", [
        firm,
        jordan,
      ]);
      return tx.query<{ client_id: string }>("select client_id from public.activities where person_id = $1", [jordan]);
    });
    expect(r.rows[0]!.client_id).toBe(acme);
  });

  it("a task's assignee must be a member of the firm", async () => {
    await expect(
      asUser(db, RACHEL, (tx) =>
        tx.query("insert into public.tasks (workspace_id, title, assignee_id, client_id) values ($1, 'x', $2, $3)", [
          firm,
          OUTSIDER,
          acme,
        ]),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("a party is exactly one of a person, a client or an organization", async () => {
    await expect(
      db.query(
        `insert into public.matter_parties (workspace_id, matter_id, role, person_id, organization, created_by)
         values ($1, $2, 'witness', $3, 'Both Inc.', $4)`,
        [firm, smithVJones, jordan, RACHEL],
      ),
    ).rejects.toThrow(/check/);
  });
});

describe("conflict search", () => {
  type Hit = { kind: string; name: string; matter_number: string | null; role: string | null; status: string | null };
  const search = (q: string, ws = firm) =>
    asUser(db, PRIYA, (tx) =>
      tx.query<Hit>("select kind, name, matter_number, role, status from public.conflict_search($1, $2)", [q, ws]),
    ).then((r) => r.rows);

  it("conflict_search finds clients, former clients, people with the matter and role they matched, and party organizations, and nothing from another firm", async () => {
    const jones = await search("jones");
    expect(jones).toContainEqual({ kind: "person", name: "Robert Jones", matter_number: "1018.003", role: "adverse_party", status: null });
    expect(jones).toContainEqual({
      kind: "organization",
      name: "Jones Holdings LLC",
      matter_number: "1018.003",
      role: "related_party",
      status: null,
    });
    expect(jones.map((h) => h.name)).not.toContain("Jones Family Trust");

    expect(await search("PEMBERTON")).toContainEqual(expect.objectContaining({ kind: "client", status: "former" }));
    expect(await search("greer")).toContainEqual(expect.objectContaining({ kind: "client", name: "Helen Greer", status: "client" }));
    expect(await search("alvarez")).toContainEqual(expect.objectContaining({ name: "José Álvarez" }));
    // A deleted client is still found: it may be a prospective client (record.test.ts checks it's marked deleted).
    expect(await search("removed")).toEqual([{ kind: "client", name: "Removed Holdings LLC", matter_number: null, role: null, status: "client" }]);
  });

  it("needs two characters, and treats % and _ as text", async () => {
    expect(await search("j")).toEqual([]);
    expect(await search("%%")).toEqual([]);
    expect(await search("_o")).toEqual([]);
  });

  it("matches word by word, best matches first, and leaves filler words out", async () => {
    // The whole name typed still finds the party it shares a word with.
    expect(await search("Jones Bakery")).toContainEqual({
      kind: "person",
      name: "Robert Jones",
      matter_number: "1018.003",
      role: "adverse_party",
      status: null,
    });
    expect((await search("Helen Greer"))[0]).toEqual(expect.objectContaining({ kind: "client", name: "Helen Greer" }));
    expect((await search("Dental Group")).map((h) => h.name)).toContain("Smith Dental Group PLLC");
    expect(await search("Bluefin Group")).toEqual([]);
  });

  it("looks in one firm, even for someone who belongs to two", async () => {
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [otherFirm, PRIYA]);
    try {
      expect((await search("jones")).map((h) => h.name)).not.toContain("Jones Family Trust");
      expect((await search("jones", otherFirm)).map((h) => h.name)).toEqual(["Jones Family Trust"]);
    } finally {
      await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [otherFirm, PRIYA]);
    }
  });
});

describe("at a firm's scale", () => {
  const ROLLBACK = Symbol("rollback");
  /** Seeds a firm of `clients` clients (two matters each) and twice as many people, then runs `fn` as its owner; rolls back. */
  async function atScale<T>(clients: number, fn: (tx: TestTx, ws: string) => Promise<T>): Promise<T> {
    let result!: T;
    await db
      .transaction(async (tx) => {
        const ws = (
          await tx.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Big Firm LLP', $1) returning id", [RACHEL])
        ).rows[0]!.id;
        await tx.query(
          `insert into public.clients (workspace_id, kind, name, status, created_by)
           select $1, 'organization', 'Client ' || i || ' ' || md5(i::text), 'client', $2 from generate_series(1, $3) i`,
          [ws, RACHEL, clients],
        );
        await tx.query(
          `insert into public.matters (workspace_id, client_id, number, name, status, lead_id, created_by, conflicts_status, conflicts_checked_at, engagement_status)
           select $1, c.id, 'M' || row_number() over () || '.' || g, 'Matter ' || g, 'open', $2, $2, 'cleared', now(), 'signed'
           from public.clients c, generate_series(1, 2) g where c.workspace_id = $1`,
          [ws, RACHEL],
        );
        await tx.query(
          `insert into public.people (workspace_id, first_name, last_name, created_by)
           select $1, 'First' || i, 'Last' || md5(i::text), $2 from generate_series(1, $3) i`,
          [ws, RACHEL, clients * 2],
        );
        await tx.exec("analyze");
        await tx.exec("set local role authenticated");
        await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [RACHEL]);
        result = await fn(tx, ws);
        throw ROLLBACK;
      })
      .catch((err) => {
        if (err !== ROLLBACK) throw err;
      });
    return result;
  }

  it("the conflict search answers in under a second (two on a shared CI runner) at 2,000 clients and 4,000 people", async () => {
    // Folding every name for every word of every search took 18 seconds at 10,000 clients, about 3.5 at 2,000.
    const ms = await atScale(2000, async (tx, ws) => {
      const search = () => tx.query("select * from public.conflict_search($1, $2)", ["Client 12 Bakery", ws]);
      // Warmed up, then the best of five: the gate runs every package's tests at once, and CI shares its
      // runner, so one slow turn of the scheduler isn't the search. The regression this guards against
      // (about 3.5 seconds at this size) is slow every time.
      await search();
      await search();
      let best = Infinity;
      for (let i = 0; i < 5; i++) {
        const start = performance.now();
        const found = await search();
        best = Math.min(best, performance.now() - start);
        expect(found.rows.length).toBeGreaterThan(0);
      }
      return best;
    });
    // About 0.4s on a laptop; a shared CI runner is slower. The CI budget leaves less than 2x to the regression.
    expect(ms).toBeLessThan(process.env.CI ? 2000 : 1000);
    // Building 2,000 clients, 4,000 matters and 4,000 people is most of the time; under a full gate it nears a minute.
  }, 180_000);

  it("the index's default order (folded name, then id) can be read from an index, a page at a time", async () => {
    const plan = await atScale(200, async (tx, ws) => {
      await tx.exec("set local enable_sort = off");
      const explained = await tx.query<{ "QUERY PLAN": string }>(
        "explain (costs off) select id from public.client_index where workspace_id = $1 order by sort_name asc nulls last, id limit 25",
        [ws],
      );
      return explained.rows.map((r) => r["QUERY PLAN"]).join("\n");
    });
    expect(plan).not.toMatch(/\bSort\b/);
  }, 60_000);
});

describe("client_facets", () => {
  it("gives the firm's practice areas and responsible members once each, in one row, and nothing of another firm's", async () => {
    const facets = await asUser(db, PRIYA, async (tx) => {
      const add = (ws: string, name: string, practice: string | null, responsible: string | null, deleted = false) =>
        tx.query(
          `insert into public.clients (workspace_id, kind, name, status, created_by, practice_area, responsible_id, deleted_at)
           values ($1, 'organization', $2, 'client', $3, $4, $5, $6)`,
          [ws, name, PRIYA, practice, responsible, deleted ? new Date().toISOString() : null],
        );
      await tx.query("update public.clients set practice_area = null, responsible_id = null where workspace_id = $1", [firm]);
      await add(firm, "Facet One", "Litigation", MARCUS);
      await add(firm, "Facet Two", "Commercial", PRIYA);
      await add(firm, "Facet Three", "Commercial", MARCUS);
      await add(firm, "Facet Removed", "Tax", RACHEL, true);
      return tx.query<{ practice_areas: string[]; responsible_ids: string[] }>("select * from public.client_facets($1)", [firm]);
    });
    expect(facets.rows).toHaveLength(1);
    expect(facets.rows[0]!.practice_areas).toEqual(["Commercial", "Litigation"]);
    expect([...facets.rows[0]!.responsible_ids].sort()).toEqual([MARCUS, PRIYA].sort());

    const elsewhere = await asUser(db, PRIYA, (tx) =>
      tx.query<{ practice_areas: string[]; responsible_ids: string[] }>("select * from public.client_facets($1)", [otherFirm]),
    );
    expect(elsewhere.rows).toEqual([{ practice_areas: [], responsible_ids: [] }]);
  });
});

describe("create_client", () => {
  const KEY = "00000000-0000-4000-8000-00000000c001";
  type Event = { action: string; actor_id: string; details: { conflict_check?: { query: string; hits: Array<Record<string, unknown>> } } };
  const create = (tx: TestTx, name: string, status = "lead") =>
    tx.query<{ id: string }>("select public.create_client(p_id => $1, p_firm => $2, p_kind => 'organization', p_name => $3, p_status => $4::public.client_status) as id", [
      KEY,
      firm,
      name,
      status,
    ]);

  it("saves the client once however often it's sent, and its audit event carries the conflict search on its name", async () => {
    const result = await asUser(db, PRIYA, async (tx) => {
      const first = await create(tx, "  Jones Bakery  ");
      const second = await create(tx, "Jones Bakery");
      const clients = await tx.query("select name, status, created_by from public.clients where id = $1", [KEY]);
      const events = await tx.query<Event>(
        "select action, actor_id, detail as details from public.audit_events where client_id = $1 or target_id = $1::text order by id",
        [KEY],
      );
      return { ids: [first.rows[0]!.id, second.rows[0]!.id], clients: clients.rows, events: events.rows };
    });
    expect(result.ids).toEqual([KEY, KEY]);
    expect(result.clients).toEqual([{ name: "Jones Bakery", status: "lead", created_by: PRIYA }]);
    // The backend's client_created event, then the search's evidence.
    expect(result.events.map((e) => [e.action, e.actor_id])).toEqual([
      ["client_created", PRIYA],
      ["client.conflicts_checked", PRIYA],
    ]);
    const event = result.events[1];
    expect(event!.details.conflict_check?.query).toBe("Jones Bakery");
    // What it found, as ids: everyone who reads the client reads the line, and a hit can be behind a wall.
    expect(event!.details.conflict_check?.hits).toContainEqual({
      kind: "person",
      record_id: robertJones,
      matter_id: smithVJones,
      role: "adverse_party",
      deleted: false,
      removed: false,
    });
    for (const hit of event!.details.conflict_check?.hits ?? []) expect(hit).not.toHaveProperty("name");
  });

  it("a client added any other way has no conflict search in its audit event", async () => {
    const details = await asUser(db, PRIYA, async (tx) => {
      const added = { rows: [{ id: "00000000-0000-4000-8000-00000000c0b2" }] };
      await tx.query("insert into public.clients (id, workspace_id, kind, name, created_by) values ($1, $2, 'person', 'Dana Whitfield', $3)", [
        added.rows[0]!.id,
        firm,
        PRIYA,
      ]);
      const events = await tx.query<{ action: string }>(
        "select action from public.audit_events where client_id = $1 or target_id = $1::text order by id",
        [added.rows[0]!.id],
      );
      return events.rows.map((e) => e.action);
    });
    expect(details).toEqual(["client_created"]);
  });

  it("refuses a former client, and a firm the person isn't in", async () => {
    await expect(asUser(db, PRIYA, (tx) => create(tx, "Bluefin Cafe", "former"))).rejects.toThrow(/lead or a client/);
    await expect(
      asUser(db, OUTSIDER, (tx) =>
        tx.query("select public.create_client(p_id => $1, p_firm => $2, p_kind => 'organization', p_name => 'Bluefin Cafe')", [KEY, firm]),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});
