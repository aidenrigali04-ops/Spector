import { beforeAll, describe, expect, it } from "vitest";
import { asUser, type TestPg, type TestTx, createTestDb, createUser } from "./harness";

/*
 * M1 Clients and matters, slice 2: what a client's record relies on. Pins per record, who did what
 * kept as it happened, the delete and restore rules, and last activity that moves back as well as
 * forward. Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000b1"; // owner
const MARCUS = "00000000-0000-4000-8000-0000000000b2"; // admin
const PRIYA = "00000000-0000-4000-8000-0000000000b3"; // attorney
const OUTSIDER = "00000000-0000-4000-8000-0000000000bf"; // owner of another firm

let db: TestPg;
let firm: string;
let otherFirm: string;
let acme: string;
let acmeMatter: string;
let jordan: string;
let robert: string;
let bluefin: string;
let otherClient: string;
let otherMatter: string;
let otherPerson: string;
let mailbox: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;

/** A client made by the server for one test, so tests don't share what they change. */
const newClient = (name: string, status = "lead") =>
  id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, $3, $4) returning id", [
    firm,
    name,
    status,
    RACHEL,
  ]);

const note = (tx: TestTx, about: { client?: string; matter?: string; person?: string }, body: string) =>
  id(
    "insert into public.activities (workspace_id, kind, client_id, matter_id, person_id, body) values ($1, 'note', $2, $3, $4, $5) returning id",
    [firm, about.client ?? null, about.matter ?? null, about.person ?? null, body],
    tx,
  );

const lastActivity = async (on: TestPg | TestTx, table: "clients" | "people", recordId: string) =>
  (await one<{ at: string | null }>(`select last_activity_at::text as at from public.${table} where id = $1`, [recordId], on)).at;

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

  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'attorney')", [
    firm,
    MARCUS,
    PRIYA,
  ]);
  otherFirm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Other Firm PLLC', $1) returning id", [OUTSIDER]);

  acme = await newClient("Acme Corp", "client");
  acmeMatter = await id(
    `insert into public.matters (workspace_id, client_id, number, name, status, lead_id, created_by, conflicts_status, conflicts_checked_at, engagement_status)
     values ($1, $2, '1001.009', 'Office lease renewal', 'open', $3, $3, 'cleared', now(), 'signed') returning id`,
    [firm, acme, RACHEL],
  );
  jordan = await id(
    `insert into public.people (workspace_id, first_name, last_name, client_id, client_roles, created_by)
     values ($1, 'Jordan', 'Park', $2, '{primary_contact}', $3) returning id`,
    [firm, acme, RACHEL],
  );
  robert = await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Robert', 'Jones', $2) returning id", [
    firm,
    RACHEL,
  ]);
  await db.query(
    "insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by) values ($1, $2, 'adverse_party', $3, $4)",
    [firm, acmeMatter, robert, RACHEL],
  );
  bluefin = await newClient("Bluefin Cafe");

  otherClient = await id(
    "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Jones Family Trust', 'client', $2) returning id",
    [otherFirm, OUTSIDER],
  );
  otherMatter = await id(
    `insert into public.matters (workspace_id, client_id, number, name, status, lead_id, created_by, conflicts_status, conflicts_checked_at, engagement_status)
     values ($1, $2, '77.001', 'Trust administration', 'open', $3, $3, 'cleared', now(), 'signed') returning id`,
    [otherFirm, otherClient, OUTSIDER],
  );
  otherPerson = await id(
    "insert into public.people (workspace_id, first_name, last_name, client_id, created_by) values ($1, 'Dana', 'Jones', $2, $3) returning id",
    [otherFirm, otherClient, OUTSIDER],
  );

  mailbox = await id("insert into public.mailboxes (workspace_id, owner_id, address) values ($1, $2, 'rachel.lee@haleortiz.example') returning id", [
    firm,
    RACHEL,
  ]);
}, 60_000);

describe("pins", () => {
  it("each record pins one note of its own: a note on Acme's matter pinned on Acme leaves the matter's pin free", async () => {
    const pins = await asUser(db, RACHEL, async (tx) => {
      const first = await note(tx, { matter: acmeMatter }, "Jordan prefers email.");
      const second = await note(tx, { matter: acmeMatter }, "Lease counter due Dec 15.");
      await tx.query("insert into public.record_pins (workspace_id, object, record_id, activity_id) values ($1, 'client', $2, $3)", [firm, acme, first]);
      await tx.query("insert into public.record_pins (workspace_id, object, record_id, activity_id) values ($1, 'matter', $2, $3)", [
        firm,
        acmeMatter,
        second,
      ]);
      const rows = await tx.query<{ object: string; pinned_by: string; body: string }>(
        `select p.object, p.pinned_by, a.body from public.record_pins p join public.activities a on a.id = p.activity_id
         where p.workspace_id = $1 order by p.object`,
        [firm],
      );
      return rows.rows;
    });
    expect(pins).toEqual([
      { object: "client", pinned_by: RACHEL, body: "Jordan prefers email." },
      { object: "matter", pinned_by: RACHEL, body: "Lease counter due Dec 15." },
    ]);
  });

  it("only a live note about the record can be pinned there, and pinning another replaces the pin", async () => {
    const pin = (tx: TestTx, activity: string, record = acme) =>
      tx.query("insert into public.record_pins (workspace_id, object, record_id, activity_id) values ($1, 'client', $2, $3)", [firm, record, activity]);

    // A call isn't a note.
    await expect(
      asUser(db, RACHEL, async (tx) => {
        const call = await id("insert into public.activities (workspace_id, kind, client_id) values ($1, 'call', $2) returning id", [firm, acme], tx);
        await pin(tx, call);
      }),
    ).rejects.toMatchObject({ code: "23514" });
    // A note about Bluefin isn't about Acme.
    await expect(
      asUser(db, RACHEL, async (tx) => {
        await pin(tx, await note(tx, { client: bluefin }, "Wants a lease review."));
      }),
    ).rejects.toMatchObject({ code: "23514" });
    // A deleted note can't be pinned.
    await expect(
      asUser(db, RACHEL, async (tx) => {
        const gone = await note(tx, { client: acme }, "Old");
        await tx.query("update public.activities set deleted_at = now() where id = $1", [gone]);
        await pin(tx, gone);
      }),
    ).rejects.toMatchObject({ code: "23514" });

    const pinned = await asUser(db, MARCUS, async (tx) => {
      const first = await note(tx, { client: acme }, "Calls before 10.");
      const second = await note(tx, { client: acme }, "Invoices to accounts@acme.example.");
      await pin(tx, first);
      await tx.query(
        `insert into public.record_pins (workspace_id, object, record_id, activity_id) values ($1, 'client', $2, $3)
         on conflict (object, record_id) do update set activity_id = excluded.activity_id`,
        [firm, acme, second],
      );
      return (await tx.query<{ activity_id: string }>("select activity_id from public.record_pins where object = 'client' and record_id = $1", [acme]))
        .rows.map((r) => r.activity_id)
        .concat(second);
    });
    expect(pinned[0]).toBe(pinned[1]);
    expect(pinned).toHaveLength(2);
  });

  it("the old pinned flag on activities is gone", async () => {
    const columns = await db.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'activities' and column_name = 'pinned'",
    );
    expect(columns.rows).toEqual([]);
  });
});

describe("attribution", () => {
  it("who created, completed or deleted a record, and its firm, can't be rewritten by a member", async () => {
    const rewrite = (sql: string, params: unknown[]) => asUser(db, MARCUS, (tx) => tx.query(sql, params));

    const noteByRachel = await id(
      "insert into public.activities (workspace_id, kind, client_id, body, created_by) values ($1, 'note', $2, 'Kickoff agenda', $3) returning id",
      [firm, acme, RACHEL],
    );
    await expect(rewrite("update public.activities set created_by = $2 where id = $1", [noteByRachel, MARCUS])).rejects.toMatchObject({
      code: "42501",
      message: expect.stringMatching(/can't be changed/),
    });

    const done = await id(
      `insert into public.tasks (workspace_id, title, assignee_id, client_id, created_by, completed_at, completed_by)
       values ($1, 'Book the kickoff room', $2, $3, $2, now(), $2) returning id`,
      [firm, RACHEL, acme],
    );
    expect((await one<{ completed_by: string }>("select completed_by from public.tasks where id = $1", [done])).completed_by).toBe(RACHEL);
    await expect(rewrite("update public.tasks set completed_by = $2 where id = $1", [done, MARCUS])).rejects.toMatchObject({ code: "42501" });
    // Re-sending the same completion time doesn't let a member name someone else either.
    await expect(rewrite("update public.tasks set completed_at = completed_at, completed_by = $2 where id = $1", [done, MARCUS])).rejects.toMatchObject({
      code: "42501",
    });

    const gone = await newClient("Removed Holdings LLC");
    await db.query("update public.clients set deleted_at = now(), deleted_by = $2 where id = $1", [gone, RACHEL]);
    await expect(rewrite("update public.clients set deleted_by = $2 where id = $1", [gone, MARCUS])).rejects.toMatchObject({ code: "42501" });
    await expect(rewrite("update public.people set created_by = $2 where id = $1", [jordan, MARCUS])).rejects.toMatchObject({ code: "42501" });
    await expect(
      rewrite("update public.matter_parties set created_by = $2 where person_id = $1", [robert, MARCUS]),
    ).rejects.toMatchObject({ code: "42501" });

    // Not even the server moves a record to another firm.
    await expect(db.query("update public.clients set workspace_id = $2 where id = $1", [bluefin, otherFirm])).rejects.toMatchObject({
      code: "42501",
    });
    await expect(db.query("update public.tasks set workspace_id = $2 where id = $1", [done, otherFirm])).rejects.toMatchObject({ code: "42501" });
  });
});

describe("delete and restore", () => {
  it("deleting stamps who deleted it, restoring clears it, and the audit log keeps both", async () => {
    const steps = await asUser(db, MARCUS, async (tx) => {
      // Naming someone else as the one who deleted it doesn't stick.
      await tx.query("update public.clients set deleted_at = now(), deleted_by = $2 where id = $1", [bluefin, RACHEL]);
      const deleted = await one<{ deleted_by: string }>("select deleted_by from public.clients where id = $1", [bluefin], tx);
      await tx.query("update public.clients set deleted_at = null where id = $1", [bluefin]);
      const restored = await one<{ deleted_by: string | null }>("select deleted_by from public.clients where id = $1", [bluefin], tx);
      return { deleted: deleted.deleted_by, restored: restored.deleted_by };
    });
    expect(steps).toEqual({ deleted: MARCUS, restored: null });

    // As the server, with Marcus as the one acting, so the audit log can be read back.
    const lead = await newClient("Harbor Light Bakery");
    await db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [MARCUS]);
      await tx.query("update public.clients set deleted_at = now() where id = $1", [lead]);
      await tx.query("update public.clients set deleted_at = null where id = $1", [lead]);
    });
    const events = await db.query<{ action: string; actor_id: string }>(
      "select action, actor_id from public.audit_events where target_id = $1 order by id",
      [lead],
    );
    expect(events.rows.map((e) => e.action)).toEqual(["client_created", "client.deleted", "client.restored"]);
    expect(events.rows.slice(1).map((e) => e.actor_id)).toEqual([MARCUS, MARCUS]);
  });

  it("a client with matters, or a person who is a party, can't be deleted", async () => {
    await expect(
      asUser(db, RACHEL, (tx) => tx.query("update public.clients set deleted_at = now() where id = $1", [acme])),
    ).rejects.toMatchObject({ code: "P0001", message: "has_matters" });
    await expect(
      asUser(db, RACHEL, (tx) => tx.query("update public.people set deleted_at = now() where id = $1", [robert])),
    ).rejects.toMatchObject({ code: "P0001", message: "is_party" });
    // A contact who isn't a party can go.
    const deleted = await asUser(db, RACHEL, async (tx) => {
      await tx.query("update public.people set deleted_at = now() where id = $1", [jordan]);
      return one<{ deleted_by: string }>("select deleted_by from public.people where id = $1", [jordan], tx);
    });
    expect(deleted.deleted_by).toBe(RACHEL);
  });

  it("a record deleted more than 90 days ago can't be restored", async () => {
    const old = await newClient("Saltmarsh Outfitters");
    await db.query("update public.clients set deleted_at = now() - interval '91 days', deleted_by = $2 where id = $1", [old, RACHEL]);
    await expect(
      asUser(db, RACHEL, (tx) => tx.query("update public.clients set deleted_at = null where id = $1", [old])),
    ).rejects.toMatchObject({ code: "P0001", message: "restore_expired" });

    const recent = await newClient("Fernway Studio");
    await db.query("update public.clients set deleted_at = now() - interval '89 days', deleted_by = $2 where id = $1", [recent, RACHEL]);
    const restored = await asUser(db, RACHEL, async (tx) => {
      await tx.query("update public.clients set deleted_at = null where id = $1", [recent]);
      return one<{ deleted_at: string | null }>("select deleted_at from public.clients where id = $1", [recent], tx);
    });
    expect(restored.deleted_at).toBeNull();
  });

  it("a deleted client or person stays in conflict searches, marked deleted, so a prospective client is never missed", async () => {
    const lead = await newClient("Marrowfinch Tailoring");
    await db.query("update public.clients set deleted_at = now(), deleted_by = $2 where id = $1", [lead, RACHEL]);
    const contact = await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Teodor', 'Marrowfinch', $2) returning id", [
      firm,
      RACHEL,
    ]);
    await db.query("update public.people set deleted_at = now(), deleted_by = $2 where id = $1", [contact, RACHEL]);

    const hits = await asUser(db, PRIYA, async (tx) =>
      (await tx.query<{ h: Record<string, unknown> }>("select to_jsonb(h) as h from public.conflict_search('Marrowfinch', $1) h", [firm])).rows.map((r) => r.h),
    );
    expect(hits).toContainEqual(expect.objectContaining({ kind: "client", record_id: lead, status: "lead", deleted: true }));
    expect(hits).toContainEqual(expect.objectContaining({ kind: "person", record_id: contact, deleted: true }));

    // A live client's hit says it isn't deleted.
    const acmeHits = await asUser(db, PRIYA, async (tx) =>
      (await tx.query<{ h: Record<string, unknown> }>("select to_jsonb(h) as h from public.conflict_search('Acme', $1) h", [firm])).rows.map((r) => r.h),
    );
    expect(acmeHits).toContainEqual(expect.objectContaining({ kind: "client", record_id: acme, matter_id: null, deleted: false }));
  });
});

describe("guards against writes the app never makes", () => {
  it("a member can't hard-delete a client, person, matter, party, activity or task", async () => {
    const lead = await newClient("Tidewater Kites");
    const person = await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Ines', 'Varga', $2) returning id", [
      firm,
      RACHEL,
    ]);
    const matter = await id(
      `insert into public.matters (workspace_id, client_id, number, name, status, lead_id, created_by)
       values ($1, $2, '1099.001', 'Kite patent', 'intake', $3, $3) returning id`,
      [firm, lead, RACHEL],
    );
    const party = await id(
      "insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, 'adverse_party', 'Gale Force Kites LLC', $3) returning id",
      [firm, matter, RACHEL],
    );
    const activity = await id(
      "insert into public.activities (workspace_id, kind, client_id, body, created_by) values ($1, 'note', $2, 'Asked about the patent', $3) returning id",
      [firm, lead, RACHEL],
    );
    const task = await id(
      "insert into public.tasks (workspace_id, title, assignee_id, client_id, created_by) values ($1, 'Send the intake form', $2, $3, $2) returning id",
      [firm, RACHEL, lead],
    );

    // Rachel owns the firm and wrote every one of these; none of them can be removed for good from the app's side.
    const rows = [
      ["activities", activity],
      ["tasks", task],
      ["matter_parties", party],
      ["matters", matter],
      ["people", person],
      ["clients", lead],
    ] as const;
    for (const [table, rowId] of rows) {
      await expect(
        asUser(db, RACHEL, (tx) => tx.query(`delete from public.${table} where id = $1`, [rowId])),
        table,
      ).rejects.toMatchObject({ code: "42501" });
    }
    for (const [table, rowId] of rows) {
      expect((await db.query(`select 1 from public.${table} where id = $1`, [rowId])).rows, table).toHaveLength(1);
    }
  });

  it("a member's delete is dated by the database, and can't be moved", async () => {
    const lead = await newClient("Copperline Signs");
    // Dated 91 days back by the member: the database dates it now, so it can still be restored.
    await db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [MARCUS]);
      await tx.query("update public.clients set deleted_at = now() - interval '91 days' where id = $1", [lead]);
    });
    const stored = await one<{ fresh: boolean; by: string }>(
      "select deleted_at > now() - interval '1 minute' as fresh, deleted_by as by from public.clients where id = $1",
      [lead],
    );
    expect(stored).toEqual({ fresh: true, by: MARCUS });

    // Moving the date of a delete, back or forward, is refused.
    for (const when of ["now() - interval '91 days'", "now() + interval '1 year'"]) {
      await expect(
        asUser(db, MARCUS, (tx) => tx.query(`update public.clients set deleted_at = ${when} where id = $1`, [lead])),
        when,
      ).rejects.toMatchObject({ code: "42501" });
    }
    const person = await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Pell', 'Arden', $2) returning id", [
      firm,
      RACHEL,
    ]);
    await db.query("update public.people set deleted_at = now(), deleted_by = $2 where id = $1", [person, RACHEL]);
    await expect(
      asUser(db, RACHEL, (tx) => tx.query("update public.people set deleted_at = now() - interval '200 days' where id = $1", [person])),
    ).rejects.toMatchObject({ code: "42501" });

    // The server still dates one: imports, and the tests here.
    await db.query("update public.clients set deleted_at = now() - interval '10 days' where id = $1", [lead]);
    const redated = await one<{ days: number }>("select extract(day from now() - deleted_at)::int as days from public.clients where id = $1", [lead]);
    expect(redated.days).toBe(10);
  });

  it("a completed task's time can't be moved to put someone else's name on it", async () => {
    const done = await id(
      `insert into public.tasks (workspace_id, title, assignee_id, client_id, created_by, completed_at, completed_by)
       values ($1, 'File the annual report', $2, $3, $2, now() - interval '1 day', $2) returning id`,
      [firm, RACHEL, acme],
    );
    await expect(
      asUser(db, MARCUS, (tx) => tx.query("update public.tasks set completed_at = now(), completed_by = $2 where id = $1", [done, PRIYA])),
    ).rejects.toMatchObject({ code: "42501" });

    // Reopened and completed again, it's whoever completes it now.
    const again = await asUser(db, MARCUS, async (tx) => {
      await tx.query("update public.tasks set completed_at = null where id = $1", [done]);
      await tx.query("update public.tasks set completed_at = now(), completed_by = $2 where id = $1", [done, PRIYA]);
      return one<{ completed_by: string }>("select completed_by from public.tasks where id = $1", [done], tx);
    });
    expect(again.completed_by).toBe(MARCUS);
  });

  it("another firm can't read, add or remove a firm's pins", async () => {
    const harborNote = await id(
      "insert into public.activities (workspace_id, kind, client_id, body, created_by) values ($1, 'note', $2, 'Prefers email after 6 pm', $3) returning id",
      [firm, acme, RACHEL],
    );
    const pinned = await asUser(db, RACHEL, async (tx) => {
      await tx.query("delete from public.record_pins where object = 'client' and record_id = $1", [acme]);
      await tx.query("insert into public.record_pins (workspace_id, object, record_id, activity_id) values ($1, 'client', $2, $3)", [firm, acme, harborNote]);
      const outsider = await (async () => {
        await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [OUTSIDER]);
        const seen = (await tx.query("select 1 from public.record_pins where record_id = $1", [acme])).rows.length;
        const removed = (await tx.query("delete from public.record_pins where record_id = $1", [acme])).affectedRows ?? 0;
        return { seen, removed };
      })();
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [RACHEL]);
      const still = (await tx.query("select 1 from public.record_pins where record_id = $1", [acme])).rows.length;
      return { outsider, still };
    });
    expect(pinned).toEqual({ outsider: { seen: 0, removed: 0 }, still: 1 });

    await expect(
      asUser(db, OUTSIDER, (tx) =>
        tx.query("insert into public.record_pins (workspace_id, object, record_id, activity_id) values ($1, 'client', $2, $3)", [firm, acme, harborNote]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("last activity moves back", () => {
  it("deleting the latest call moves the client's and person's last activity back, and deleting the only one empties it", async () => {
    const client = await newClient("Tidemark Labs");
    const person = await id(
      "insert into public.people (workspace_id, first_name, last_name, client_id, created_by) values ($1, 'Lena', 'Ruiz', $2, $3) returning id",
      [firm, client, RACHEL],
    );
    const seen = await asUser(db, RACHEL, async (tx) => {
      const call = (at: string) =>
        id(
          "insert into public.activities (workspace_id, kind, client_id, person_id, occurred_at) values ($1, 'call', $2, $3, $4) returning id",
          [firm, client, person, at],
          tx,
        );
      const earlier = await call("2026-12-01T15:00:00Z");
      const later = await call("2026-12-03T15:00:00Z");
      const both = async () => [await lastActivity(tx, "clients", client), await lastActivity(tx, "people", person)];
      const atFirst = await both();
      await tx.query("update public.activities set deleted_at = now() where id = $1", [later]);
      const afterOne = await both();
      await tx.query("update public.activities set deleted_at = now() where id = $1", [earlier]);
      const afterBoth = await both();
      await tx.query("update public.activities set deleted_at = null where id = $1", [later]);
      const restored = await both();
      return { atFirst, afterOne, afterBoth, restored };
    });
    expect(seen.atFirst).toEqual(["2026-12-03 15:00:00+00", "2026-12-03 15:00:00+00"]);
    expect(seen.afterOne).toEqual(["2026-12-01 15:00:00+00", "2026-12-01 15:00:00+00"]);
    expect(seen.afterBoth).toEqual([null, null]);
    expect(seen.restored).toEqual(["2026-12-03 15:00:00+00", "2026-12-03 15:00:00+00"]);
  });

  it("uncompleting a task and unfiling a thread move last activity back too", async () => {
    const client = await newClient("Copperleaf Partners");
    await db.query("insert into public.activities (workspace_id, kind, client_id, occurred_at, created_by) values ($1, 'note', $2, '2026-11-20T15:00:00Z', $3)", [
      firm,
      client,
      RACHEL,
    ]);
    const task = await id(
      `insert into public.tasks (workspace_id, title, assignee_id, client_id, created_by, completed_at)
       values ($1, 'Send the engagement letter', $2, $3, $2, '2026-11-25T15:00:00Z') returning id`,
      [firm, RACHEL, client],
    );
    expect(await lastActivity(db, "clients", client)).toBe("2026-11-25 15:00:00+00");
    await db.query("update public.tasks set completed_at = null where id = $1", [task]);
    expect(await lastActivity(db, "clients", client)).toBe("2026-11-20 15:00:00+00");

    const thread = await id(
      `insert into public.mail_threads (mailbox_id, workspace_id, subject, client_id, last_message_at)
       values ($1, $2, 'Engagement letter', $3, '2026-11-28T15:00:00Z') returning id`,
      [mailbox, firm, client],
    );
    expect(await lastActivity(db, "clients", client)).toBe("2026-11-28 15:00:00+00");
    await db.query("update public.mail_threads set client_id = null where id = $1", [thread]);
    expect(await lastActivity(db, "clients", client)).toBe("2026-11-20 15:00:00+00");
  });
});

describe("links stay in the firm", () => {
  it("an activity can't be linked to another firm's matter or person, and the refusal doesn't say the record exists", async () => {
    const refusal = (column: "matter_id" | "person_id", target: string) =>
      asUser(db, RACHEL, (tx) =>
        tx.query(`insert into public.activities (workspace_id, kind, ${column}, body) values ($1, 'note', $2, 'x')`, [firm, target]),
      ).then(
        () => null,
        (e: { code?: string; message?: string; detail?: string }) => ({ code: e.code, message: e.message, detail: e.detail }),
      );
    const nobody = "00000000-0000-4000-8000-00000000dead";
    for (const [column, target] of [
      ["matter_id", otherMatter],
      ["person_id", otherPerson],
    ] as const) {
      const theirs = await refusal(column, target);
      // Refused by the link check (23503) or, for a matter, by the read wall before it (42501).
      expect(["23503", "42501"]).toContain(theirs?.code);
      // Another firm's record is refused exactly as one that doesn't exist: nothing says it's there.
      expect(theirs).toEqual(await refusal(column, nobody));
      expect(JSON.stringify(theirs)).not.toContain(otherClient);
    }
  });
});

describe("timeline", () => {
  type Row = { key: string; kind: string; at: string; by_name: string | null; title: string | null; body: string; matter_number: string | null; data: Record<string, unknown> };
  let client: string;
  let lena: string;

  const page = (tx: TestTx, args: { object?: string; id?: string; kinds?: string[]; by?: string; before?: { at: string; key: string }; size?: number }) =>
    tx
      .query<Row>(
        `select key, kind, at::text as at, by_name, title, body, matter_number, data
         from public.timeline($1, $2, $3, $4, $5, $6, $7)`,
        [args.object ?? "client", args.id ?? client, args.kinds ?? null, args.by ?? null, args.before?.at ?? null, args.before?.key ?? null, args.size ?? 50],
      )
      .then((r) => r.rows);

  beforeAll(async () => {
    client = await newClient("Brightloom Media", "client");
    const matter = await id(
      `insert into public.matters (workspace_id, client_id, number, name, status, lead_id, created_by, conflicts_status, conflicts_checked_at, engagement_status)
       values ($1, $2, '1077.002', 'Licensing dispute', 'open', $3, $3, 'cleared', now(), 'signed') returning id`,
      [firm, client, RACHEL],
    );
    lena = await id(
      "insert into public.people (workspace_id, first_name, last_name, client_id, created_by) values ($1, 'Lena', 'Ruiz', $2, $3) returning id",
      [firm, client, RACHEL],
    );
    const activity = (kind: string, at: string, by: string, extra: Record<string, unknown> = {}) =>
      db.query(
        `insert into public.activities (workspace_id, kind, client_id, matter_id, person_id, occurred_at, title, body, direction, outcome, duration_minutes, created_by, deleted_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [firm, kind, client, extra.matter ?? null, extra.person ?? null, at, extra.title ?? null, extra.body ?? "", extra.direction ?? null, extra.outcome ?? null, extra.duration ?? null, by, extra.deleted ?? null],
      );
    await activity("note", "2026-11-02T15:00:00Z", RACHEL, { body: "Signed the engagement letter." });
    await activity("call", "2026-11-10T15:00:00Z", MARCUS, { title: "Licensing terms", direction: "outbound", outcome: "connected", duration: 20, person: lena, matter });
    await activity("meeting", "2026-11-12T15:00:00Z", RACHEL, { title: "Kickoff", duration: 45 });
    await activity("note", "2026-11-13T15:00:00Z", RACHEL, { body: "Deleted", deleted: "2026-11-14T15:00:00Z" });
    // Five notes at one moment, to page across.
    for (let i = 0; i < 5; i++) await activity("note", "2026-11-20T15:00:00Z", i % 2 ? MARCUS : RACHEL, { body: `Same time ${i}` });
    await db.query(
      `insert into public.tasks (workspace_id, title, assignee_id, client_id, created_by, completed_at, completed_by)
       values ($1, 'Send the term sheet', $2, $3, $2, '2026-11-15T15:00:00Z', $2), ($1, 'Still open', $2, $3, $2, null, null)`,
      [firm, RACHEL, client],
    );
    const thread = async (box: string, subject: string, at: string) => {
      const t = await id(
        "insert into public.mail_threads (mailbox_id, workspace_id, subject, client_id, last_message_at) values ($1, $2, $3, $4, $5) returning id",
        [box, firm, subject, client, at],
      );
      await db.query(
        `insert into public.mail_messages (thread_id, workspace_id, direction, from_name, from_address, sent_at, body_text)
         values ($1, $2, 'outbound', 'Rachel Lee', 'rachel.lee@haleortiz.example', $3::timestamptz - interval '1 hour', 'Draft attached.'),
                ($1, $2, 'inbound', 'Lena Ruiz', 'lena@brightloom.example', $3, 'Looks good.')`,
        [t, firm, at],
      );
    };
    await thread(mailbox, "Term sheet", "2026-11-25T15:00:00Z");
    const marcusBox = await id("insert into public.mailboxes (workspace_id, owner_id, address) values ($1, $2, 'marcus.ortiz@haleortiz.example') returning id", [
      firm,
      MARCUS,
    ]);
    await thread(marcusBox, "Marcus's thread", "2026-11-26T15:00:00Z");
  });

  it("the timeline lists a client's notes, calls, meetings, completed tasks and the caller's filed threads, newest first", async () => {
    const rows = await asUser(db, RACHEL, (tx) => page(tx, {}));
    expect(rows.map((r) => [r.kind, r.at.slice(0, 10)])).toEqual([
      ["email", "2026-11-25"],
      ["note", "2026-11-20"],
      ["note", "2026-11-20"],
      ["note", "2026-11-20"],
      ["note", "2026-11-20"],
      ["note", "2026-11-20"],
      ["task", "2026-11-15"],
      ["meeting", "2026-11-12"],
      ["call", "2026-11-10"],
      ["note", "2026-11-02"],
    ]);
    const email = rows[0]!;
    expect(email).toMatchObject({ title: "Term sheet", body: "Looks good.", by_name: "Rachel Lee" });
    expect(email.data).toEqual({ messages: 2, last_from: "Lena Ruiz", last_inbound: true });
    const call = rows.find((r) => r.kind === "call")!;
    expect(call).toMatchObject({ title: "Licensing terms", by_name: "Marcus Ortiz", matter_number: "1077.002" });
    expect(call.data).toEqual({ direction: "outbound", outcome: "connected", duration_minutes: 20, mentions: [] });
    expect(rows.find((r) => r.kind === "task")).toMatchObject({ title: "Send the term sheet", by_name: "Rachel Lee" });

    // A person's timeline is what's about them.
    const lenas = await asUser(db, RACHEL, (tx) => page(tx, { object: "person", id: lena }));
    expect(lenas.map((r) => r.kind)).toEqual(["call"]);
  });

  it("pages never repeat or skip an item, even when items share a time", async () => {
    const { all, paged } = await asUser(db, RACHEL, async (tx) => {
      const all = (await page(tx, {})).map((r) => r.key);
      const paged: string[] = [];
      let before: { at: string; key: string } | undefined;
      for (;;) {
        const rows = await page(tx, { before, size: 3 });
        paged.push(...rows.map((r) => r.key));
        if (rows.length < 3) break;
        const last = rows.at(-1)!;
        before = { at: last.at, key: last.key };
      }
      return { all, paged };
    });
    expect(paged).toEqual(all);
    expect(new Set(paged).size).toBe(paged.length);
  });

  it("it filters by kind and by the colleague who logged the item", async () => {
    const [calls, marcus, notesByRachel] = await asUser(db, RACHEL, (tx) =>
      Promise.all([page(tx, { kinds: ["call"] }), page(tx, { by: MARCUS }), page(tx, { kinds: ["note"], by: RACHEL })]),
    );
    expect(calls.map((r) => r.kind)).toEqual(["call"]);
    expect(marcus.map((r) => r.kind)).toEqual(["note", "note", "call"]);
    expect(notesByRachel).toHaveLength(4);
  });

  it("the record's pinned note is flagged, and can be read on its own however old it is", async () => {
    const { flagged, alone } = await asUser(db, RACHEL, async (tx) => {
      const oldest = (await page(tx, { kinds: ["note"] })).at(-1)!;
      await tx.query("insert into public.record_pins (workspace_id, object, record_id, activity_id) values ($1, 'client', $2, $3)", [
        firm,
        client,
        oldest.key.slice("note:".length),
      ]);
      const flagged = (await tx.query<{ key: string; pinned: boolean }>("select key, pinned from public.timeline('client', $1) where pinned", [client])).rows;
      const alone = (
        await tx.query<{ key: string }>("select key from public.timeline('client', $1, pinned_only => true)", [client])
      ).rows;
      return { flagged: flagged.map((r) => r.key), alone: alone.map((r) => r.key), oldest: oldest.key };
    });
    expect(flagged).toHaveLength(1);
    expect(alone).toEqual(flagged);
  });

  it("the timeline of a matter shows its notes, tasks, email and stage moves; the client's shows the stage moves too", async () => {
    const copperline = await newClient("Copperline Studio", "client");
    const lease = await id(
      `insert into public.matters (workspace_id, client_id, number, name, lead_id, created_by)
       values ($1, $2, '1088.001', 'Studio lease', $3, $3) returning id`,
      [firm, copperline, RACHEL],
    );
    // Another of the client's matters, with a note of its own that the lease's timeline leaves out.
    const other = await id(
      `insert into public.matters (workspace_id, client_id, number, name, lead_id, created_by)
       values ($1, $2, '1088.002', 'Trademark filing', $3, $3) returning id`,
      [firm, copperline, RACHEL],
    );
    await db.query(
      `insert into public.activities (workspace_id, kind, client_id, matter_id, occurred_at, body, created_by)
       values ($1, 'note', $2, $3, '2026-11-03T15:00:00Z', 'Landlord wants a five-year term.', $4),
              ($1, 'note', $2, $5, '2026-11-03T16:00:00Z', 'Search the mark first.', $4)`,
      [firm, copperline, lease, RACHEL, other],
    );
    await db.query(
      `insert into public.tasks (workspace_id, title, assignee_id, client_id, matter_id, created_by, completed_at, completed_by)
       values ($1, 'Review the lease', $2, $3, $4, $2, '2026-11-04T15:00:00Z', $2)`,
      [firm, RACHEL, copperline, lease],
    );
    await db.query(
      "insert into public.mail_threads (mailbox_id, workspace_id, subject, client_id, matter_id, last_message_at) values ($1, $2, 'Lease draft', $3, $4, '2026-11-05T15:00:00Z')",
      [mailbox, firm, copperline, lease],
    );
    const stage = (name: string) =>
      id(
        "select s.id from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id where p.workspace_id = $1 and p.kind = 'intake' and s.name = $2",
        [firm, name],
      );
    const [newLead, consultation, conflicts] = [await stage("New lead"), await stage("Consultation"), await stage("Conflicts")];

    const got = await asUser(db, RACHEL, async (tx) => {
      await tx.query("select public.move_matter($1, $2, $3)", [lease, consultation, newLead]);
      await tx.query("select public.move_matter($1, $2, $3)", [lease, conflicts, consultation]);
      return {
        matter: await page(tx, { object: "matter", id: lease }),
        client: await page(tx, { id: copperline, kinds: ["stage"] }),
      };
    });
    expect(got.matter.map((r) => r.kind)).toEqual(["stage", "stage", "email", "task", "note"]);
    expect(got.matter[0]).toMatchObject({ title: "Moved to Conflicts", by_name: "Rachel Lee", matter_number: "1088.001" });
    expect(got.matter[0]!.data).toEqual({
      from: "Consultation",
      to: "Conflicts",
      pipeline: "Intake",
      matter_number: "1088.001",
      matter_name: "Studio lease",
    });
    expect(got.matter[3]).toMatchObject({ title: "Review the lease" });
    expect(got.matter[4]).toMatchObject({ body: "Landlord wants a five-year term." });
    expect(got.client.map((r) => r.title)).toEqual(["Moved to Conflicts", "Moved to Consultation"]);
  });

  it("another member's filed threads never appear, and another firm's record gives nothing", async () => {
    const marcus = await asUser(db, MARCUS, (tx) => page(tx, { kinds: ["email"] }));
    expect(marcus.map((r) => r.title)).toEqual(["Marcus's thread"]);
    const outsider = await asUser(db, OUTSIDER, (tx) => page(tx, {}));
    expect(outsider).toEqual([]);
  });
});

describe("editing a property", () => {
  type Saved = { saved: boolean; value?: unknown; reason?: string; by?: string | null; at?: string | null; conflicts?: { kind: string; record_id: string; name: string }[] };

  /** Runs update_property as whoever the transaction is signed in as. Values are JSON, as the app sends them. */
  const edit = async (tx: TestTx, object: string, recordId: string, property: string, expected: unknown, value: unknown) =>
    (
      await one<{ r: Saved }>(
        "select public.update_property($1, $2, $3, $4::jsonb, $5::jsonb) as r",
        [object, recordId, property, expected === null ? null : JSON.stringify(expected), value === null ? null : JSON.stringify(value)],
        tx,
      )
    ).r;

  const signInAs = (tx: TestTx, userId: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);

  it("a matter's listed properties are edited the same way", async () => {
    const got = await asUser(db, RACHEL, async (tx) => {
      const saved = await edit(tx, "matter", acmeMatter, "jurisdiction", null, "New York");
      await signInAs(tx, MARCUS);
      const stale = await edit(tx, "matter", acmeMatter, "jurisdiction", null, "California");
      const fees = await edit(tx, "matter", acmeMatter, "fee_terms", null, "flat_fee");
      return { saved, stale, fees };
    });
    expect(got.saved).toEqual({ saved: true, value: "New York" });
    expect(got.stale).toMatchObject({ saved: false, reason: "changed", value: "New York", by: "Rachel Lee" });
    expect(got.fees).toEqual({ saved: true, value: "flat_fee" });
  });

  it("update_property saves when the property still holds what the person saw", async () => {
    const harbor = await newClient("Harbor Dental");
    const result = await asUser(db, RACHEL, async (tx) => {
      const status = await edit(tx, "client", harbor, "status", "lead", "client");
      // An empty property is filled and cleared the same way: what the person saw was nothing.
      const filled = await edit(tx, "client", harbor, "email", null, "office@harbordental.example");
      const cleared = await edit(tx, "client", harbor, "email", "office@harbordental.example", null);
      const row = await one<{ status: string; email: string | null }>("select status, email from public.clients where id = $1", [harbor], tx);
      const history = (
        await tx.query<{ property: string; old_value: unknown; new_value: unknown; changed_by: string; changed_by_name: string; source: string }>(
          "select property, old_value, new_value, changed_by, changed_by_name, source from public.property_changes where record_id = $1 order by id",
          [harbor],
        )
      ).rows;
      return { status, filled, cleared, row, history };
    });
    expect(result.status).toEqual({ saved: true, value: "client" });
    expect(result.filled).toEqual({ saved: true, value: "office@harbordental.example" });
    expect(result.cleared).toEqual({ saved: true, value: null });
    expect(result.row).toEqual({ status: "client", email: null });
    expect(result.history).toContainEqual({
      property: "status",
      old_value: "lead",
      new_value: "client",
      changed_by: RACHEL,
      changed_by_name: "Rachel Lee",
      source: "app",
    });
    expect(result.history.filter((h) => h.property === "email").map((h) => [h.old_value, h.new_value])).toEqual([
      [null, "office@harbordental.example"],
      ["office@harbordental.example", null],
    ]);
  });

  it("it refuses when someone else changed the property first, saying who, when and to what", async () => {
    const larkspur = await newClient("Larkspur Bakery");
    const result = await asUser(db, MARCUS, async (tx) => {
      const marcus = await edit(tx, "client", larkspur, "status", "lead", "client");
      // Rachel opened the record before Marcus saved: she still sees Lead.
      await signInAs(tx, RACHEL);
      const rachel = await edit(tx, "client", larkspur, "status", "lead", "former");
      const row = await one<{ status: string }>("select status from public.clients where id = $1", [larkspur], tx);
      return { marcus, rachel, status: row.status };
    });
    expect(result.marcus).toEqual({ saved: true, value: "client" });
    expect(result.rachel).toMatchObject({ saved: false, reason: "changed", value: "client", by: "Marcus Ortiz" });
    expect(Number.isNaN(Date.parse(result.rachel.at ?? ""))).toBe(false);
    expect(result.status).toBe("client");
  });

  it("a save that finds the property already holding what it wanted is saved, not refused", async () => {
    const quay = await newClient("Quayside Books");
    const result = await asUser(db, MARCUS, async (tx) => {
      await edit(tx, "client", quay, "status", "lead", "client");
      // Rachel saw Lead and wants Client: what she wanted already holds (her first answer may have been lost).
      await signInAs(tx, RACHEL);
      const rachel = await edit(tx, "client", quay, "status", "lead", "client");
      const history = (await tx.query("select changed_by from public.property_changes where record_id = $1 and property = 'status'", [quay])).rows;
      return { rachel, history };
    });
    expect(result.rachel).toEqual({ saved: true, value: "client" });
    expect(result.history).toEqual([{ changed_by: MARCUS }]);
  });

  it("a change to another property doesn't block the save", async () => {
    const quill = await newClient("Quill & Ink Press");
    const result = await asUser(db, MARCUS, async (tx) => {
      await edit(tx, "client", quill, "practice_area", null, "Intellectual property");
      await signInAs(tx, RACHEL);
      const status = await edit(tx, "client", quill, "status", "lead", "client");
      const row = await one<{ status: string; practice_area: string }>("select status, practice_area from public.clients where id = $1", [quill], tx);
      return { status, row };
    });
    expect(result.status).toEqual({ saved: true, value: "client" });
    expect(result.row).toEqual({ status: "client", practice_area: "Intellectual property" });
  });

  it("nothing is saved to a deleted client or another firm's", async () => {
    const gone = await newClient("Dunmore Freight");
    await db.query("update public.clients set deleted_at = now(), deleted_by = $2 where id = $1", [gone, RACHEL]);
    const result = await asUser(db, RACHEL, async (tx) => ({
      deleted: await edit(tx, "client", gone, "status", "lead", "client"),
      otherFirms: await edit(tx, "client", otherClient, "status", "client", "former"),
      otherFirmsPerson: await edit(tx, "person", otherPerson, "first_name", "Dana", "Diane"),
      nowhere: await edit(tx, "client", "00000000-0000-4000-8000-00000000dead", "status", "client", "former"),
    }));
    expect(result.deleted).toEqual({ saved: false, reason: "missing" });
    // Another firm's record answers exactly as one that doesn't exist: nothing tells them apart.
    expect(result.otherFirms).toEqual(result.nowhere);
    expect(result.otherFirmsPerson).toEqual(result.nowhere);
    expect(result.nowhere).toEqual({ saved: false, reason: "missing" });
    const after = await one<{ status: string; first_name: string }>(
      "select c.status, p.first_name from public.clients c, public.people p where c.id = $1 and p.id = $2",
      [otherClient, otherPerson],
    );
    expect(after).toEqual({ status: "client", first_name: "Dana" });
    expect((await one<{ status: string }>("select status from public.clients where id = $1", [gone])).status).toBe("lead");
  });

  it("renaming a client keeps the conflict search on the new name as evidence", async () => {
    const northwind = await newClient("Northwind Traders");
    const result = await asUser(db, RACHEL, async (tx) => {
      const renamed = await edit(tx, "client", northwind, "name", "Northwind Traders", "Acme Northwind");
      // A rename made another way is kept with its own search.
      await tx.query("update public.clients set name = 'Bluefin Northwind' where id = $1", [northwind]);
      const events = (
        await tx.query<{ action: string; actor_id: string; target_id: string; details: { from: string; to: string; conflict_check: { query: string; hits: { kind: string; record_id: string; name: string }[] } } }>(
          "select action, actor_id, target_id, detail as details from public.audit_events where workspace_id = $1 and action = 'client.renamed' order by id",
          [firm],
        )
      ).rows;
      return { renamed, events };
    });

    expect(result.renamed).toMatchObject({ saved: true, value: "Acme Northwind" });
    const named = (hits: { kind: string; record_id: string; name: string }[]) => hits.filter((h) => h.kind === "client").map((h) => h.record_id);
    expect(named(result.renamed.conflicts ?? [])).toContain(acme);
    expect(named(result.renamed.conflicts ?? [])).not.toContain(northwind);

    expect(result.events).toHaveLength(2);
    const [first, second] = result.events;
    expect(first).toMatchObject({ action: "client.renamed", actor_id: RACHEL, target_id: northwind });
    expect(first!.details).toMatchObject({ from: "Northwind Traders", to: "Acme Northwind", conflict_check: { query: "Acme Northwind" } });
    // The person saw the names; the line, read by everyone who reads the client, keeps ids.
    const ids = ({ kind, record_id, matter_id, role, deleted, removed }: Record<string, unknown>) => ({ kind, record_id, matter_id, role, deleted, removed });
    expect(first!.details.conflict_check.hits).toEqual((result.renamed.conflicts ?? []).map(ids));
    expect(second!.details).toMatchObject({ from: "Acme Northwind", to: "Bluefin Northwind", conflict_check: { query: "Bluefin Northwind" } });
    expect(named(second!.details.conflict_check.hits)).toContain(bluefin);
    expect(named(second!.details.conflict_check.hits)).not.toContain(northwind);
  });

  it("only listed properties can be edited", async () => {
    const refused = (object: string, recordId: string, property: string, expected: unknown, value: unknown) =>
      expect(asUser(db, RACHEL, (tx) => edit(tx, object, recordId, property, expected, value))).rejects.toMatchObject({ code: "22023" });

    await refused("client", acme, "workspace_id", firm, otherFirm);
    await refused("client", acme, "created_by", RACHEL, MARCUS);
    await refused("client", acme, "deleted_at", null, "2026-12-01T00:00:00Z");
    await refused("client", acme, "kind", "organization", "person");
    await refused("client", acme, "name = 'x', workspace_id", "Acme Corp", "x");
    await refused("person", jordan, "client_id", acme, bluefin);
    // A matter's status and stages move only through move_matter.
    await refused("matter", acmeMatter, "status", "open", "closed");
    await refused("matter", acmeMatter, "work_stage_id", null, null);
    await refused("matter", acmeMatter, "conflicts_checked_at", null, "2026-12-01T00:00:00Z");
    // A person's property on a client, or a client's on a person, isn't theirs.
    await refused("client", acme, "first_name", null, "Acme");
    await refused("person", jordan, "status", null, "client");
  });
});

describe("mentions", () => {
  const nobody = "00000000-0000-4000-8000-00000000dead";
  const mention = (tx: TestTx, mentions: string[]) =>
    id("insert into public.activities (workspace_id, kind, client_id, body, mentions) values ($1, 'note', $2, 'x', $3) returning id", [firm, acme, mentions], tx);
  const remention = (tx: TestTx, activity: string, mentions: string[]) =>
    tx.query("update public.activities set body = 'edited', mentions = $2 where id = $1", [activity, mentions]);

  const mentionsOf = async (on: TestPg | TestTx, activity: string) =>
    (await one<{ mentions: string[] }>("select mentions from public.activities where id = $1", [activity], on)).mentions;

  it("mentions must be members of the firm", async () => {
    const saved = await asUser(db, RACHEL, async (tx) => mentionsOf(tx, await mention(tx, [MARCUS, PRIYA])));
    expect(saved).toEqual([MARCUS, PRIYA]);

    // Someone of another firm is refused exactly as no one at all is: nothing says they exist.
    const refusal = (mentions: string[]) =>
      asUser(db, RACHEL, (tx) => mention(tx, mentions)).then(
        () => null,
        (e: { code?: string; message?: string }) => ({ code: e.code, message: e.message }),
      );
    const theirs = await refusal([MARCUS, OUTSIDER]);
    expect(theirs).toMatchObject({ code: "23503" });
    expect(theirs).toEqual(await refusal([nobody]));

    // Nor can an edit add one.
    await expect(asUser(db, RACHEL, async (tx) => remention(tx, await mention(tx, [MARCUS]), [MARCUS, OUTSIDER]))).rejects.toMatchObject({
      code: "23503",
    });
  });

  it("a colleague who has left stays mentioned in what was written before, and the note can still be edited", async () => {
    const LEFT = "00000000-0000-4000-8000-0000000000b4";
    await createUser(db, LEFT, "lee.left@haleortiz.example");
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, LEFT]);
    const before = await id(
      "insert into public.activities (workspace_id, kind, client_id, body, mentions, created_by) values ($1, 'note', $2, 'x', $3, $4) returning id",
      [firm, await newClient("Northwind Studio"), [LEFT], RACHEL],
    );
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, LEFT]);

    const after = await asUser(db, RACHEL, async (tx) => {
      await remention(tx, before, [LEFT, MARCUS]);
      return mentionsOf(tx, before);
    });
    expect(after).toEqual([LEFT, MARCUS]);
    // A new note can't mention them.
    await expect(asUser(db, RACHEL, (tx) => mention(tx, [LEFT]))).rejects.toMatchObject({ code: "23503" });
  });

  it("calls and meetings carry their mentions to the timeline, as notes do", async () => {
    const rows = await asUser(db, RACHEL, async (tx) => {
      await tx.query(
        "insert into public.activities (workspace_id, kind, client_id, body, mentions, direction) values ($1, 'call', $2, 'Ask @Marcus Ortiz', $3, 'outbound')",
        [firm, bluefin, [MARCUS]],
      );
      await tx.query("insert into public.activities (workspace_id, kind, client_id, title, body, mentions) values ($1, 'meeting', $2, 'Kickoff', 'With @Marcus Ortiz', $3)", [
        firm,
        bluefin,
        [MARCUS],
      ]);
      return (await tx.query<{ kind: string; data: { mentions?: string[] } }>("select kind, data from public.timeline('client', $1)", [bluefin])).rows;
    });
    expect(rows.map((r) => [r.kind, r.data.mentions])).toEqual(
      expect.arrayContaining([
        ["call", [MARCUS]],
        ["meeting", [MARCUS]],
      ]),
    );
  });
});

describe("who can change an activity", () => {
  it("only the colleague who logged an activity can change or delete it, and anyone in the firm can pin it", async () => {
    const client = await newClient("Ashgrove Dental");
    const byRachel = await id("insert into public.activities (workspace_id, kind, client_id, body, created_by) values ($1, 'note', $2, 'Prefers calls', $3) returning id", [
      firm,
      client,
      RACHEL,
    ]);
    const asMarcus = (sql: string, params: unknown[] = []) => asUser(db, MARCUS, (tx) => tx.query(sql, [byRachel, ...params]));
    await expect(asMarcus("update public.activities set body = 'Prefers email' where id = $1")).rejects.toMatchObject({ code: "42501" });
    await expect(asMarcus("update public.activities set deleted_at = now() where id = $1")).rejects.toMatchObject({ code: "42501" });
    await expect(asMarcus("update public.activities set mentions = '{}', occurred_at = now() where id = $1")).rejects.toMatchObject({ code: "42501" });
    await expect(asMarcus("delete from public.activities where id = $1")).rejects.toMatchObject({ code: "42501" });

    const pinned = await asUser(db, MARCUS, async (tx) => {
      await tx.query("insert into public.record_pins (workspace_id, object, record_id, activity_id) values ($1, 'client', $2, $3)", [firm, client, byRachel]);
      return (await tx.query("select 1 from public.record_pins where object = 'client' and record_id = $1", [client])).rows.length;
    });
    expect(pinned).toBe(1);

    const edited = await asUser(db, RACHEL, async (tx) => {
      await tx.query("update public.activities set body = 'Prefers email', deleted_at = now() where id = $1", [byRachel]);
      return one<{ body: string }>("select body from public.activities where id = $1", [byRachel], tx);
    });
    expect(edited.body).toBe("Prefers email");
  });
});

describe("follows and recently deleted", () => {
  it("a member follows and unfollows a client, and sees only their own follows", async () => {
    // Marcus follows Acme, recorded by the server.
    await db.query("insert into public.follows (workspace_id, user_id, object, record_id) values ($1, $2, 'client', $3)", [firm, MARCUS, acme]);
    const seen = await asUser(db, RACHEL, async (tx) => {
      await tx.query("insert into public.follows (workspace_id, object, record_id) values ($1, 'client', $2)", [firm, acme]);
      const following = (await tx.query<{ user_id: string; record_id: string }>("select user_id, record_id from public.follows")).rows;
      // Marcus's follow isn't Rachel's to remove.
      const removedTheirs = (await tx.query("delete from public.follows where user_id = $1", [MARCUS])).affectedRows;
      await tx.query("delete from public.follows where object = 'client' and record_id = $1", [acme]);
      const left = (await tx.query("select 1 from public.follows")).rows.length;
      return { following, removedTheirs, left };
    });
    expect(seen).toEqual({ following: [{ user_id: RACHEL, record_id: acme }], removedTheirs: 0, left: 0 });
    expect((await db.query("select 1 from public.follows where user_id = $1", [MARCUS])).rows).toHaveLength(1);

    const follow = (workspace: string, object: string, record: string, user?: string) =>
      asUser(db, RACHEL, (tx) =>
        user
          ? tx.query("insert into public.follows (workspace_id, user_id, object, record_id) values ($1, $4, $2, $3)", [workspace, object, record, user])
          : tx.query("insert into public.follows (workspace_id, object, record_id) values ($1, $2, $3)", [workspace, object, record]),
      );
    // Not for someone else. A record from another firm is refused as one that doesn't exist, whichever firm is named.
    await expect(follow(firm, "client", bluefin, MARCUS)).rejects.toMatchObject({ code: "42501" });
    await expect(follow(otherFirm, "client", otherClient)).rejects.toMatchObject({ code: "23503" });
    await expect(follow(firm, "client", otherClient)).rejects.toMatchObject({ code: "23503" });
    await expect(follow(firm, "matter", otherMatter)).rejects.toMatchObject({ code: "23503" });
    await expect(follow(firm, "person", otherPerson)).rejects.toMatchObject({ code: "23503" });
    // A person and a matter of the firm's can be followed.
    await expect(follow(firm, "person", jordan)).resolves.toBeDefined();
    await expect(follow(firm, "matter", acmeMatter)).resolves.toBeDefined();
  });

  it("deleted_records lists the firm's clients and people deleted in the last 90 days", async () => {
    const recent = await newClient("Larkspur Florist");
    const expired = await newClient("Quarry Hill Partners");
    const live = await newClient("Pinecrest Optics");
    const person = await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Ines', 'Moreau', $2) returning id", [
      firm,
      RACHEL,
    ]);
    const elsewhere = await id(
      "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Bramble & Co', 'lead', $2) returning id",
      [otherFirm, OUTSIDER],
    );
    await db.query("update public.clients set deleted_at = now() - interval '3 days', deleted_by = $2 where id = $1", [recent, MARCUS]);
    await db.query("update public.clients set deleted_at = now() - interval '91 days', deleted_by = $2 where id = $1", [expired, RACHEL]);
    await db.query("update public.people set deleted_at = now() - interval '1 day', deleted_by = $2 where id = $1", [person, RACHEL]);
    await db.query("update public.clients set deleted_at = now(), deleted_by = $2 where id = $1", [elsewhere, OUTSIDER]);
    const ours = [recent, expired, live, person, elsewhere];

    type Row = { object: string; id: string; name: string; deleted_by_name: string | null; purge_on_time: boolean };
    const list = (tx: TestTx) =>
      tx.query<Row>(
        `select object, id, name, deleted_by_name, purge_after = deleted_at + interval '90 days' as purge_on_time
         from public.deleted_records where id = any($1) order by deleted_at desc`,
        [ours],
      );
    const rows = await asUser(db, RACHEL, async (tx) => (await list(tx)).rows);
    expect(rows).toEqual([
      { object: "person", id: person, name: "Ines Moreau", deleted_by_name: "Rachel Lee", purge_on_time: true },
      { object: "client", id: recent, name: "Larkspur Florist", deleted_by_name: "Marcus Ortiz", purge_on_time: true },
    ]);

    // Restored, it leaves the list; a client's record reads it while it's in the list, and not after.
    const after = await asUser(db, RACHEL, async (tx) => {
      const readable = (await tx.query<{ id: string }>("select id from public.client_records where id = any($1) order by name", [ours])).rows.map((r) => r.id);
      const indexed = (await tx.query("select 1 from public.client_index where id = any($1) and id <> $2", [ours, live])).rows.length;
      await tx.query("update public.people set deleted_at = null where id = $1", [person]);
      return { readable, indexed, listed: (await list(tx)).rows.map((r) => r.id) };
    });
    expect(after).toEqual({ readable: [recent, live], indexed: 0, listed: [recent] });
  });
});

describe("the People index", () => {
  it("person_index lists each person and individual client once, and nothing deleted or of another firm", async () => {
    // Inés is an individual client and a related party on Acme's matter; Theo was one until he was deleted.
    const ines = await id(
      "insert into public.clients (workspace_id, kind, name, email, status, created_by) values ($1, 'person', 'Inés Ruiz', 'ines.ruiz@mail.example', 'client', $2) returning id",
      [firm, RACHEL],
    );
    const theo = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'person', 'Theo Grant', 'lead', $2) returning id", [
      firm,
      RACHEL,
    ]);
    // Mira was the billing contact at Harbor Kilns, which was deleted; Otto was deleted himself.
    const kilns = await newClient("Harbor Kilns", "former");
    const mira = await id(
      "insert into public.people (workspace_id, first_name, last_name, client_id, client_roles, created_by) values ($1, 'Mira', 'Holt', $2, '{billing_contact}', $3) returning id",
      [firm, kilns, RACHEL],
    );
    const otto = await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Otto', 'Brandt', $2) returning id", [
      firm,
      RACHEL,
    ]);
    await db.query("update public.clients set deleted_at = now(), deleted_by = $2 where id = any($1)", [[theo, kilns], RACHEL]);
    await db.query("update public.people set deleted_at = now(), deleted_by = $2 where id = $1", [otto, RACHEL]);
    // Robert is a witness on Acme's matter as well as the adverse party: two roles, one row.
    await db.query("insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by) values ($1, $2, 'witness', $3, $4)", [
      firm,
      acmeMatter,
      robert,
      RACHEL,
    ]);
    await db.query("insert into public.matter_parties (workspace_id, matter_id, role, client_id, created_by) values ($1, $2, 'related_party', $3, $4)", [
      firm,
      acmeMatter,
      ines,
      RACHEL,
    ]);
    const elsewhere = await id(
      "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'person', 'Inés Ruiz', 'client', $2) returning id",
      [otherFirm, OUTSIDER],
    );
    // Organizations are clients, not people: Acme and Bluefin never appear.
    const ours = [jordan, robert, ines, theo, mira, otto, acme, bluefin, otherPerson, elsewhere];

    type Row = {
      id: string;
      record: string;
      name: string;
      client_id: string | null;
      client_name: string | null;
      status: string | null;
      contact_roles: string[];
      party_roles: string[];
    };
    const seen = await asUser(db, RACHEL, async (tx) => ({
      rows: (
        await tx.query<Row>(
          `select id, record, name, client_id, client_name, status, contact_roles, party_roles
           from public.person_index where id = any($1) order by sort_name, id`,
          [ours],
        )
      ).rows,
      // A contact is found by their client's name as well as their own.
      byClient: (await tx.query<{ id: string }>("select id from public.person_index where id = any($1) and search_text like '%acme corp%'", [ours])).rows.map(
        (r) => r.id,
      ),
    }));
    expect(seen.rows).toEqual([
      { id: ines, record: "client", name: "Inés Ruiz", client_id: null, client_name: null, status: "client", contact_roles: [], party_roles: ["related_party"] },
      { id: jordan, record: "person", name: "Jordan Park", client_id: acme, client_name: "Acme Corp", status: null, contact_roles: ["primary_contact"], party_roles: [] },
      // Her client is gone, and her roles there with it.
      { id: mira, record: "person", name: "Mira Holt", client_id: null, client_name: null, status: null, contact_roles: [], party_roles: [] },
      { id: robert, record: "person", name: "Robert Jones", client_id: null, client_name: null, status: null, contact_roles: [], party_roles: ["adverse_party", "witness"] },
    ]);
    expect(seen.byClient).toEqual([jordan]);

    // The other firm sees its own, and nothing of Hale & Ortiz's.
    const theirs = await asUser(db, OUTSIDER, async (tx) =>
      (await tx.query<{ id: string }>("select id from public.person_index where id = any($1) order by name", [ours])).rows.map((r) => r.id),
    );
    expect(theirs.sort()).toEqual([otherPerson, elsewhere].sort());
  });
});
