import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser } from "./harness";

/*
 * M1 Clients and matters, slice 2: what a client's record relies on. Pins per record, who did what
 * kept as it happened, the delete and restore rules, and last activity that moves back as well as
 * forward. Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000b1"; // owner
const MARCUS = "00000000-0000-4000-8000-0000000000b2"; // admin
const PRIYA = "00000000-0000-4000-8000-0000000000b3"; // attorney
const OUTSIDER = "00000000-0000-4000-8000-0000000000bf"; // owner of another firm

let db: PGlite;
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

async function one<T>(sql: string, params: unknown[] = [], on: PGlite | Transaction = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const id = async (sql: string, params: unknown[], on: PGlite | Transaction = db) => (await one<{ id: string }>(sql, params, on)).id;

/** A client made by the server for one test, so tests don't share what they change. */
const newClient = (name: string, status = "lead") =>
  id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, $3, $4) returning id", [
    firm,
    name,
    status,
    RACHEL,
  ]);

const note = (tx: Transaction, about: { client?: string; matter?: string; person?: string }, body: string) =>
  id(
    "insert into public.activities (workspace_id, kind, client_id, matter_id, person_id, body) values ($1, 'note', $2, $3, $4, $5) returning id",
    [firm, about.client ?? null, about.matter ?? null, about.person ?? null, body],
    tx,
  );

const lastActivity = async (on: PGlite | Transaction, table: "clients" | "people", recordId: string) =>
  (await one<{ at: string | null }>(`select last_activity_at::text as at from public.${table} where id = $1`, [recordId], on)).at;

beforeAll(async () => {
  db = await createTestDb();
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
    `insert into public.matters (workspace_id, client_id, number, name, status, lead_id, created_by)
     values ($1, $2, '1001.009', 'Office lease renewal', 'open', $3, $3) returning id`,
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
    `insert into public.matters (workspace_id, client_id, number, name, status, lead_id, created_by)
     values ($1, $2, '77.001', 'Trust administration', 'open', $3, $3) returning id`,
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
    const pin = (tx: Transaction, activity: string, record = acme) =>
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
    expect(events.rows.map((e) => e.action)).toEqual(["client.created", "client.deleted", "client.restored"]);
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
      expect(theirs).toMatchObject({ code: "23503" });
      // Another firm's record is refused exactly as one that doesn't exist: nothing says it's there.
      expect(theirs).toEqual(await refusal(column, nobody));
      expect(JSON.stringify(theirs)).not.toContain(otherClient);
    }
  });
});
