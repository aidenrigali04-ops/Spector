import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asAnon, asUser, createTestDb, createUser } from "./harness";

// Hale & Ortiz LLP, the synthetic firm. Every name and address is invented.
const RACHEL = "00000000-0000-4000-8000-0000000000a1"; // owner
const MARCUS = "00000000-0000-4000-8000-0000000000a2"; // admin
const PRIYA = "00000000-0000-4000-8000-0000000000a3"; // attorney
const DANIEL = "00000000-0000-4000-8000-0000000000a4"; // paralegal
const OUTSIDER = "00000000-0000-4000-8000-0000000000ff"; // another firm

let db: PGlite;
let firm: string;
let otherFirm: string;
let acme: string;
let nda: string;
let mailbox: string;
let thread: string;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const r = await db.query<T>(sql, params);
  return r.rows[0]!;
}

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, MARCUS, "marcus.ortiz@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, DANIEL, "daniel.kim@haleortiz.example");
  await createUser(db, OUTSIDER, "sam@otherfirm.example");
  await db.query("update public.profiles set display_name = 'Rachel Lee', title = 'Partner' where id = $1", [RACHEL]);
  await db.query("update public.profiles set display_name = 'Marcus Ortiz' where id = $1", [MARCUS]);
  await db.query("update public.profiles set display_name = 'Priya Shah' where id = $1", [PRIYA]);

  // As the server: the firm, its members, a client, a matter and Rachel's mailbox.
  firm = (
    await one<{ id: string }>(
      "insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id",
      [RACHEL],
    )
  ).id;
  await db.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'admin'), ($1, $3, 'attorney'), ($1, $4, 'paralegal')`,
    [firm, MARCUS, PRIYA, DANIEL],
  );
  otherFirm = (
    await one<{ id: string }>(
      "insert into public.workspaces (kind, name, created_by) values ('org', 'Other Firm PLLC', $1) returning id",
      [OUTSIDER],
    )
  ).id;

  acme = (
    await one<{ id: string }>(
      "insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id",
      [firm, RACHEL],
    )
  ).id;
  nda = (
    await one<{ id: string }>(
      `insert into public.matters (workspace_id, client_id, number, name, status, lead_id, created_by, conflicts_status, conflicts_checked_at, engagement_status)
       values ($1, $2, '2026-0101', 'Vendor NDA', 'open', $3, $3, 'cleared', now(), 'signed') returning id`,
      [firm, acme, RACHEL],
    )
  ).id;

  mailbox = (
    await one<{ id: string }>(
      "insert into public.mailboxes (workspace_id, owner_id, address) values ($1, $2, 'rachel.lee@haleortiz.example') returning id",
      [firm, RACHEL],
    )
  ).id;
  thread = (
    await one<{ id: string }>(
      `insert into public.mail_threads (mailbox_id, workspace_id, subject, last_message_at)
       values ($1, $2, 'Northwind kickoff', now()) returning id`,
      [mailbox, firm],
    )
  ).id;
  await db.query(
    `insert into public.mail_messages (thread_id, workspace_id, direction, from_name, from_address, to_addresses, sent_at, body_text)
     values ($1, $2, 'inbound', 'Jordan Park', 'jordan.park@acme.example', '{rachel.lee@haleortiz.example}', now(), 'Kickoff notes attached.')`,
    [thread, firm],
  );
}, 60_000);

describe("firm roles", () => {
  it("has the plan's six roles, in order", async () => {
    const r = await db.query<{ role: string }>("select unnest(enum_range(null::public.member_role))::text as role");
    expect(r.rows.map((x) => x.role)).toEqual(["owner", "admin", "attorney", "paralegal", "staff", "billing"]);
  });

  it("the firm's creator is its owner", async () => {
    const r = await one<{ role: string }>(
      "select role from public.workspace_members where workspace_id = $1 and user_id = $2",
      [firm, RACHEL],
    );
    expect(r.role).toBe("owner");
  });

  it("an admin can change a role, a paralegal cannot", async () => {
    const changed = await asUser(db, MARCUS, (tx) =>
      tx.query("update public.workspace_members set role = 'staff' where workspace_id = $1 and user_id = $2 returning role", [
        firm,
        DANIEL,
      ]),
    );
    expect(changed.rows).toHaveLength(1);

    const blocked = await asUser(db, DANIEL, (tx) =>
      tx.query("update public.workspace_members set role = 'admin' where workspace_id = $1 and user_id = $2 returning role", [
        firm,
        DANIEL,
      ]),
    );
    expect(blocked.rows).toHaveLength(0);
  });

  it("nobody can make someone the owner through the API", async () => {
    await expect(
      asUser(db, RACHEL, (tx) =>
        tx.query("update public.workspace_members set role = 'owner' where workspace_id = $1 and user_id = $2", [
          firm,
          MARCUS,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("a membership cannot be moved to another firm", async () => {
    await expect(
      asUser(db, MARCUS, (tx) =>
        tx.query("update public.workspace_members set workspace_id = $1 where user_id = $2", [otherFirm, PRIYA]),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("people", () => {
  it("colleagues see each other's names, titles and emails; other firms do not", async () => {
    const seen = await asUser(db, PRIYA, (tx) => tx.query<{ display_name: string }>("select display_name from public.profiles"));
    expect(seen.rows.map((r) => r.display_name).sort()).toEqual(["Marcus Ortiz", "Priya Shah", "Rachel Lee", "daniel.kim"]);

    const outsider = await asUser(db, OUTSIDER, (tx) => tx.query("select id from public.profiles"));
    expect(outsider.rows).toHaveLength(1);
  });

  it("new profiles carry the sign-in email", async () => {
    const r = await one<{ email: string }>("select email from public.profiles where id = $1", [PRIYA]);
    expect(r.email).toBe("priya.shah@haleortiz.example");
  });

  it("people can edit their name and title but not their email", async () => {
    const r = await asUser(db, PRIYA, (tx) =>
      tx.query<{ title: string }>("update public.profiles set title = 'Associate' where id = $1 returning title", [PRIYA]),
    );
    expect(r.rows[0]?.title).toBe("Associate");
    await expect(
      asUser(db, PRIYA, (tx) => tx.query("update public.profiles set email = 'x@example.com' where id = $1", [PRIYA])),
    ).rejects.toThrow(/permission denied/);
  });

  it("a changed sign-in email reaches the profile", async () => {
    await db.query("update auth.users set email = 'daniel.kim2@haleortiz.example' where id = $1", [DANIEL]);
    const r = await one<{ email: string }>("select email from public.profiles where id = $1", [DANIEL]);
    expect(r.email).toBe("daniel.kim2@haleortiz.example");
    await db.query("update auth.users set email = 'daniel.kim@haleortiz.example' where id = $1", [DANIEL]);
  });
});

describe("firm settings", () => {
  it("an admin renames the firm and the change is audited", async () => {
    const events = await asUser(db, MARCUS, async (tx) => {
      await tx.query("update public.workspaces set name = 'Hale, Ortiz & Lee LLP' where id = $1", [firm]);
      return (
        await tx.query<{ action: string; actor_label: string; summary: string }>(
          "select action, actor_label, summary from public.audit_events where workspace_id = $1 and action = 'firm.renamed'",
          [firm],
        )
      ).rows;
    });
    expect(events).toEqual([
      { action: "firm.renamed", actor_label: "Marcus Ortiz", summary: "Renamed the firm from Hale & Ortiz LLP to Hale, Ortiz & Lee LLP" },
    ]);
  });

  it("an attorney cannot rename the firm", async () => {
    const r = await asUser(db, PRIYA, (tx) =>
      tx.query("update public.workspaces set name = 'Priya Law' where id = $1 returning id", [firm]),
    );
    expect(r.rows).toHaveLength(0);
  });

  it("a workspace's kind and creator never change", async () => {
    await expect(
      asUser(db, RACHEL, (tx) => tx.query("update public.workspaces set created_by = $1 where id = $2", [MARCUS, firm])),
    ).rejects.toThrow(/permission denied/);
  });

  it("rejects a time zone that is not shaped like one", async () => {
    await expect(
      asUser(db, RACHEL, (tx) => tx.query("update public.workspaces set timezone = 'not a zone' where id = $1", [firm])),
    ).rejects.toThrow(/timezone/);
  });
});

describe("audit log", () => {
  it("records the firm's creation, its members and its clients and matters", async () => {
    const r = await db.query<{ action: string; actor_label: string; summary: string }>(
      "select action, actor_label, summary from public.audit_events where workspace_id = $1 order by id",
      [firm],
    );
    expect(r.rows).toEqual([
      { action: "member.added", actor_label: "Specter", summary: "Added Rachel Lee as owner" },
      { action: "firm.created", actor_label: "Rachel Lee", summary: "Created Hale & Ortiz LLP" },
      { action: "member.added", actor_label: "Specter", summary: "Added Marcus Ortiz as admin" },
      { action: "member.added", actor_label: "Specter", summary: "Added Priya Shah as attorney" },
      { action: "member.added", actor_label: "Specter", summary: "Added daniel.kim as paralegal" },
      { action: "client.created", actor_label: "Rachel Lee", summary: "Added the client Acme Corp" },
      { action: "matter.opened", actor_label: "Rachel Lee", summary: "Opened Vendor NDA (2026-0101)" },
    ]);
  });

  it("owners and admins read the firm's log; members read only their own entries", async () => {
    const count = (user: string) =>
      asUser(db, user, async (tx) => (await tx.query("select id from public.audit_events where workspace_id = $1", [firm])).rows.length);
    // The server records a sign-in for Priya.
    await db.query(
      `insert into public.audit_events (workspace_id, actor_id, actor_label, actor_email, action, summary)
       values ($1, $2, 'Priya Shah', 'priya.shah@haleortiz.example', 'auth.signed_in', 'Signed in with an email code')`,
      [firm, PRIYA],
    );
    const total = (await db.query("select id from public.audit_events where workspace_id = $1", [firm])).rows.length;
    expect(await count(RACHEL)).toBe(total);
    expect(await count(MARCUS)).toBe(total);
    expect(await count(PRIYA)).toBe(1);
    expect(await count(DANIEL)).toBe(0);
    expect(await count(OUTSIDER)).toBe(0);
  });

  it("people cannot write to the log, even about themselves", async () => {
    await expect(
      asUser(db, RACHEL, (tx) =>
        tx.query(
          `insert into public.audit_events (workspace_id, actor_id, actor_label, action, summary)
           values ($1, $2, 'Rachel Lee', 'auth.signed_in', 'Signed in')`,
          [firm, RACHEL],
        ),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("nobody can edit, delete or truncate an entry, the server included", async () => {
    await expect(db.query("update public.audit_events set summary = 'tampered'")).rejects.toThrow(/append-only/);
    await expect(db.query("delete from public.audit_events")).rejects.toThrow(/append-only/);
    await expect(db.query("truncate public.audit_events")).rejects.toThrow(/append-only/);
  });

  it("a firm with history cannot be deleted", async () => {
    await expect(
      asUser(db, RACHEL, (tx) => tx.query("delete from public.workspaces where id = $1", [firm])),
    ).rejects.toThrow(/foreign key/);
  });
});

describe("AI work log", () => {
  const insertRun = (user: string, label: string, status = "succeeded") =>
    one<{ id: string }>(
      `insert into public.ai_runs
         (workspace_id, user_id, user_label, feature, source, recording, status, requested_model, model, effort,
          input_tokens, output_tokens, thinking_tokens, cost_usd, latency_ms, request)
       values ($1, $2, $3, 'test_call', 'replay', 'test_call@1', $4, 'claude-opus-5-5', 'claude-opus-5-5', 'low',
          1200, 300, 120, 0.0108, 840, 'Run a test call')
       returning id`,
      [firm, user, label, status],
    );

  it("every run is also an audit event attributed to the person who asked", async () => {
    const run = await insertRun(PRIYA, "Priya Shah");
    const event = await one<{ actor_label: string; summary: string; details: Record<string, unknown> }>(
      "select actor_label, summary, details from public.audit_events where target_id = $1",
      [run.id],
    );
    expect(event.actor_label).toBe("Priya Shah");
    expect(event.summary).toBe("Ran test call");
    expect(event.details).toMatchObject({ model: "claude-opus-5-5", source: "replay", status: "succeeded" });

    const refused = await insertRun(PRIYA, "Priya Shah", "refused");
    const refusedEvent = await one<{ summary: string }>("select summary from public.audit_events where target_id = $1", [
      refused.id,
    ]);
    expect(refusedEvent.summary).toBe("Ran test call (refused)");
  });

  it("admins see every run; members see only theirs; nobody else sees any", async () => {
    await insertRun(RACHEL, "Rachel Lee");
    const seen = (user: string) =>
      asUser(db, user, async (tx) => (await tx.query("select id from public.ai_runs")).rows.length);
    const total = (await db.query("select id from public.ai_runs")).rows.length;
    expect(await seen(MARCUS)).toBe(total);
    expect(await seen(PRIYA)).toBe(2);
    expect(await seen(DANIEL)).toBe(0);
    expect(await seen(OUTSIDER)).toBe(0);
  });

  it("people cannot record runs; only the gateway, as the server, can", async () => {
    await expect(
      asUser(db, PRIYA, (tx) =>
        tx.query(
          `insert into public.ai_runs (workspace_id, user_id, user_label, feature, source, status, requested_model, model,
             effort, latency_ms, request)
           values ($1, $2, 'Priya Shah', 'test_call', 'live', 'succeeded', 'm', 'm', 'low', 1, 'x')`,
          [firm, PRIYA],
        ),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("runs cannot be edited or deleted, the server included", async () => {
    await expect(db.query("update public.ai_runs set cost_usd = 0")).rejects.toThrow(/append-only/);
    await expect(db.query("delete from public.ai_runs")).rejects.toThrow(/append-only/);
  });

  it("a replay or sample names the recording it played back, and a live run doesn't", async () => {
    const insert = (source: string, recording: string | null) =>
      db.query(
        `insert into public.ai_runs (workspace_id, user_id, user_label, feature, source, recording, status,
           requested_model, model, effort, latency_ms, request)
         values ($1, $2, 'Priya Shah', 'test_call', $3, $4, 'succeeded', 'm', 'm', 'low', 1, 'x')`,
        [firm, PRIYA, source, recording],
      );
    await expect(insert("replay", null)).rejects.toThrow(/check constraint/);
    await expect(insert("live", "test_call@1")).rejects.toThrow(/check constraint/);
    await expect(insert("replay", "../secrets")).rejects.toThrow(/check constraint/);
    await expect(insert("replay", "test_call@1-0123456789ab")).resolves.toBeDefined();
    await expect(insert("live", null)).resolves.toBeDefined();
    await expect(insert("sample", null)).rejects.toThrow(/check constraint/);
    await expect(insert("sample", "test_call@1")).resolves.toBeDefined();
  });

  it("a sample carries no usage or cost, since no model produced it", async () => {
    const insert = (column: string, value: number | string) =>
      db.query(
        `insert into public.ai_runs (workspace_id, user_id, user_label, feature, source, recording, status,
           requested_model, model, effort, latency_ms, request, ${column})
         values ($1, $2, 'Priya Shah', 'test_call', 'sample', 'test_call@1', 'succeeded', 'm', 'm', 'low', 1, 'x', $3)`,
        [firm, PRIYA, value],
      );
    for (const column of ["input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens"])
      await expect(insert(column, 5), column).rejects.toThrow(/check constraint/);
    await expect(insert("cost_usd", 0.01)).rejects.toThrow(/check constraint/);
    await expect(insert("attempts", '[{"model":"m"}]')).rejects.toThrow(/check constraint/);
    await expect(insert("thinking_tokens", 0)).resolves.toBeDefined();
  });

  it("a run can only point at a matter of its own firm", async () => {
    const insert = (workspace: string) =>
      db.query(
        `insert into public.ai_runs (workspace_id, user_id, user_label, feature, matter_id, source, status,
           requested_model, model, effort, latency_ms, request)
         values ($1, $2, 'Priya Shah', 'test_call', $3, 'live', 'succeeded', 'm', 'm', 'low', 1, 'x')`,
        [workspace, PRIYA, nda],
      );
    await expect(insert(otherFirm)).rejects.toThrow(/foreign key/);
    await expect(insert(firm)).resolves.toBeDefined();
  });

  it("thinking can never exceed output", async () => {
    await expect(
      db.query(
        `insert into public.ai_runs (workspace_id, user_id, user_label, feature, source, status, requested_model, model,
           effort, output_tokens, thinking_tokens, latency_ms, request)
         values ($1, $2, 'Priya Shah', 'test_call', 'live', 'succeeded', 'm', 'm', 'low', 10, 11, 1, 'x')`,
        [firm, PRIYA],
      ),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("clients and matters", () => {
  it("every member of the firm sees its clients and matters; other firms see none", async () => {
    const view = (user: string) =>
      asUser(db, user, async (tx) => ({
        clients: (await tx.query("select id from public.clients")).rows.length,
        matters: (await tx.query("select id from public.matters")).rows.length,
      }));
    expect(await view(DANIEL)).toEqual({ clients: 1, matters: 1 });
    expect(await view(OUTSIDER)).toEqual({ clients: 0, matters: 0 });
  });

  it("a matter's client must belong to the same firm", async () => {
    const theirs = await one<{ id: string }>(
      "insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'person', 'Pat Doe', $2) returning id",
      [otherFirm, OUTSIDER],
    );
    await expect(
      asUser(db, RACHEL, (tx) =>
        tx.query(
          "insert into public.matters (workspace_id, client_id, number, name, created_by) values ($1, $2, '2026-0999', 'Stolen', $3)",
          [firm, theirs.id, RACHEL],
        ),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("a matter's lead must be a member of the firm", async () => {
    await expect(
      asUser(db, RACHEL, (tx) =>
        tx.query(
          "insert into public.matters (workspace_id, client_id, number, name, lead_id, created_by) values ($1, $2, '2026-0102', 'Lease', $3, $4)",
          [firm, acme, OUTSIDER, RACHEL],
        ),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("a member who leads matters cannot be removed until the matters have a new lead", async () => {
    await expect(
      asUser(db, MARCUS, async (tx) => {
        await tx.query("update public.matters set lead_id = $1 where id = $2", [PRIYA, nda]);
        await tx.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, PRIYA]);
      }),
    ).rejects.toThrow(/foreign key/);
  });

  it("a closed matter always has a closing date: closing it dates it, and the date can't be cleared", async () => {
    const closed = await asUser(db, RACHEL, async (tx) => {
      await tx.query("update public.matters set status = 'closed' where id = $1", [nda]);
      const r = await tx.query<{ closed_on: string; today: string }>(
        "select closed_on::text as closed_on, (now() at time zone 'America/New_York')::date::text as today from public.matters where id = $1",
        [nda],
      );
      return r.rows[0]!;
    });
    expect(closed.closed_on).toBe(closed.today);

    await expect(
      asUser(db, RACHEL, async (tx) => {
        await tx.query("update public.matters set status = 'closed' where id = $1", [nda]);
        await tx.query("update public.matters set closed_on = null where id = $1", [nda]);
      }),
    ).rejects.toThrow(/check constraint/);
  });

  it("matter numbers are unique within a firm", async () => {
    await expect(
      asUser(db, RACHEL, (tx) =>
        tx.query(
          "insert into public.matters (workspace_id, client_id, number, name, created_by) values ($1, $2, '2026-0101', 'Duplicate', $3)",
          [firm, acme, RACHEL],
        ),
      ),
    ).rejects.toThrow(/unique/);
  });
});

describe("synthetic mailbox", () => {
  it("only the mailbox's owner reads its threads and messages", async () => {
    const view = (user: string) =>
      asUser(db, user, async (tx) => ({
        mailboxes: (await tx.query("select id from public.mailboxes")).rows.length,
        threads: (await tx.query("select id from public.mail_threads")).rows.length,
        messages: (await tx.query("select id from public.mail_messages")).rows.length,
      }));
    expect(await view(RACHEL)).toEqual({ mailboxes: 1, threads: 1, messages: 1 });
    expect(await view(MARCUS)).toEqual({ mailboxes: 0, threads: 0, messages: 0 });
  });

  it("filing a thread to a matter files it to the matter's client, and is audited", async () => {
    const result = await asUser(db, RACHEL, async (tx) => {
      const filed = await tx.query<{ client_id: string; matter_id: string }>(
        "update public.mail_threads set matter_id = $1 where id = $2 returning client_id, matter_id",
        [nda, thread],
      );
      const event = await tx.query<{ summary: string; actor_label: string }>(
        "select summary, actor_label from public.audit_events where action = 'mail.thread_filed' and target_id = $1",
        [thread],
      );
      return { filed: filed.rows[0], event: event.rows[0] };
    });
    expect(result.filed).toEqual({ client_id: acme, matter_id: nda });
    expect(result.event).toEqual({ summary: 'Filed the email "Northwind kickoff" to Vendor NDA (2026-0101)', actor_label: "Rachel Lee" });
  });

  it("the owner files threads but cannot rewrite them", async () => {
    await expect(
      asUser(db, RACHEL, (tx) => tx.query("update public.mail_threads set subject = 'Edited' where id = $1", [thread])),
    ).rejects.toThrow(/permission denied/);
  });

  it("a colleague cannot file someone else's thread", async () => {
    const r = await asUser(db, MARCUS, (tx) =>
      tx.query("update public.mail_threads set client_id = $1 where id = $2 returning id", [acme, thread]),
    );
    expect(r.rows).toHaveLength(0);
  });

  it("a thread cannot be filed to another firm's matter", async () => {
    const theirClient = await one<{ id: string }>(
      "insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'person', 'Lee Roe', $2) returning id",
      [otherFirm, OUTSIDER],
    );
    await expect(
      asUser(db, RACHEL, (tx) => tx.query("update public.mail_threads set client_id = $1 where id = $2", [theirClient.id, thread])),
    ).rejects.toThrow(/foreign key/);
  });
});

describe("anonymous access", () => {
  it("anonymous visitors cannot read any of the new tables", async () => {
    for (const table of ["audit_events", "ai_runs", "clients", "matters", "mailboxes", "mail_threads", "mail_messages"]) {
      await expect(asAnon(db, (tx) => tx.query(`select * from public.${table}`))).rejects.toThrow(/permission denied/);
    }
  });
});
