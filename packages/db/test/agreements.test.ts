import { fieldsIn, markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { asAnon, createTestDb, createUser, ON_REAL_POSTGRES, testSpectorDb, type TestPg } from "./harness";

/*
 * Agreements (PandaDoc): templates, agreements, recipients and the trail. Hale & Ortiz LLP is synthetic; every
 * name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000a1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000a2"; // paralegal, off the walled matter
const SAM = "00000000-0000-4000-8000-0000000000a3"; // attorney
const OUTSIDER = "00000000-0000-4000-8000-0000000000af"; // owner of another firm

const STARTERS = [
  ["a9ee0000-0000-4000-8000-000000000001", "Engagement letter"],
  ["a9ee0000-0000-4000-8000-000000000002", "Hourly fee agreement"],
  ["a9ee0000-0000-4000-8000-000000000003", "Flat fee agreement"],
  ["a9ee0000-0000-4000-8000-000000000004", "Contingency fee agreement"],
  ["a9ee0000-0000-4000-8000-000000000005", "Mutual NDA"],
  ["a9ee0000-0000-4000-8000-000000000006", "Conflict waiver"],
] as const;

let db: TestPg;
let firm: string;
let otherFirm: string;
let acme: string;
let bluefin: string;
let acmeMatter: string;
let walledMatter: string;
let acmePerson: string;
let otherPerson: string;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const id = async (sql: string, params: unknown[], on: Queryable = db) => (await one<{ id: string }>(sql, params, on)).id;

/** Runs `fn` as a signed-in member, with row-level security, and commits (asUser rolls back). */
const asUser = <T>(_db: TestPg, user: string, fn: (tx: Queryable) => Promise<T>): Promise<T> =>
  testSpectorDb(_db).asMember(user, fn);

async function refused(p: Promise<unknown>): Promise<Error & { code?: string; hint?: string }> {
  return p.then(
    () => {
      throw new Error("expected the statement to be refused");
    },
    (e: Error & { code?: string; hint?: string }) => e,
  );
}

/** A draft, made as `user` through the table, as the server's create does. */
const draft = (user: string, opts: { client?: string; matter?: string | null; title?: string } = {}) =>
  asUser(db, user, (tx) =>
    id(
      `insert into public.agreements (workspace_id, client_id, matter_id, title, template_id)
       values ($1, $2, $3, $4, 'a9ee0000-0000-4000-8000-000000000001') returning id`,
      [firm, opts.client ?? acme, opts.matter ?? null, opts.title ?? "Engagement letter"],
      tx,
    ),
  );

/** What the send function will do (Slice 3), as the server: the agreement is sent. */
const markSent = (agreement: string) =>
  db.query("update public.agreements set status = 'sent', sent_at = now(), sent_by = $2 where id = $1", [
    agreement,
    RACHEL,
  ]);

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  await createUser(db, OUTSIDER, "owner@otherfirm.example");
  await db.query("update public.profiles set display_name = 'Rachel Lee' where id = $1", [RACHEL]);

  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney')", [
    firm,
    PRIYA,
    SAM,
  ]);
  otherFirm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Other Firm PLLC', $1) returning id", [OUTSIDER]);

  const client = (ws: string, name: string, by: string) =>
    id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', $2, $3) returning id", [ws, name, by]);
  acme = await client(firm, "Acme Corp", RACHEL);
  bluefin = await client(firm, "Bluefin Ltd", RACHEL);
  const otherClient = await client(otherFirm, "Elsewhere Inc.", OUTSIDER);
  acmeMatter = await id(
    "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, '2001.001', 'Office lease', 'open', $3, $3) returning id",
    [firm, acme, RACHEL],
  );
  walledMatter = await id(
    "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, '2002.001', 'Bluefin acquisition', 'walled', $3, $3) returning id",
    [firm, bluefin, RACHEL],
  );
  acmePerson = await id(
    "insert into public.people (workspace_id, client_id, first_name, last_name, email, created_by) values ($1, $2, 'Ada', 'Moss', 'ada@acme.example', $3) returning id",
    [firm, acme, RACHEL],
  );
  otherPerson = await id(
    "insert into public.people (workspace_id, client_id, first_name, email, created_by) values ($1, $2, 'Eve', 'eve@elsewhere.example', $3) returning id",
    [otherFirm, otherClient, OUTSIDER],
  );

  // On a real Postgres every table is emptied first, the starters too: stand-ins take their ids.
  if (ON_REAL_POSTGRES) {
    for (const [tid, name] of STARTERS) {
      await db.query(
        `insert into public.agreement_templates (id, name, category, roles, body, source)
         values ($1, $2, 'other', '[{"key":"client","label":"Client","kind":"signer"}]', $2, 'spector') on conflict (id) do nothing`,
        [tid, name],
      );
    }
  }
}, 60_000);

describe("starter templates", () => {
  it("every member reads Spector's six; nobody signed out does, and no member writes one", async () => {
    const names = await asUser(db, PRIYA, (tx) =>
      tx.query<{ name: string }>("select name from public.agreement_templates where source = 'spector' order by name"),
    );
    expect(names.rows.map((r) => r.name)).toEqual(STARTERS.map(([, n]) => n).sort());
    const anon = await asAnon(db, (tx) => tx.query("select 1 from public.agreement_templates").then(() => "ok", (e: { code?: string }) => e.code));
    expect(anon).toBe("42501");
    const write = await refused(
      asUser(db, RACHEL, (tx) =>
        // The firm's own templates are members' to add (agreement-templates.test.ts); a starter never is.
        tx.query(
          `insert into public.agreement_templates (workspace_id, name, category, roles, body, source)
           values (null, 'Mine', 'other', '[{"key":"client","label":"Client","kind":"signer"}]', 'x', 'spector')`,
        ),
      ),
    );
    expect(write.code).toBe("42501");
  });

  it.skipIf(ON_REAL_POSTGRES)("has the client tick what they acknowledge: a consent or a receipt is never a box to leave empty", async () => {
    const texts = await db.query<{ name: string; body: string }>(
      `select name, body from public.agreement_templates where source = 'spector' and body like '%[[checkbox%'
       union all select title, body from public.agreement_clauses where source = 'spector' and body like '%[[checkbox%'`,
    );
    const boxes = texts.rows.flatMap((t) => fieldsIn(markupToDoc(t.body)).filter((f) => f.kind === "checkbox").map((f) => [t.name, f.label, f.required]));
    expect(boxes).toHaveLength(3);
    expect(boxes.filter(([, , required]) => !required)).toEqual([]);
  });

  it("each starter names its roles and carries a body with fields for them", async () => {
    if (ON_REAL_POSTGRES) return;
    const rows = await db.query<{ name: string; roles: { key: string }[]; body: string }>(
      "select name, roles, body from public.agreement_templates where source = 'spector'",
    );
    for (const t of rows.rows) {
      for (const role of t.roles) expect(t.body, `${t.name}: ${role.key}`).toContain(`[[signature:${role.key}]]`);
    }
  });
});

describe("making a draft", () => {
  it("is the member's own draft, whatever the insert says, and the trail and audit log record it", async () => {
    const ag = await asUser(db, SAM, (tx) =>
      id(
        `insert into public.agreements (workspace_id, client_id, title, status, sent_at, revision, content_hash)
         values ($1, $2, '  Retainer  ', 'draft', null, 9, null) returning id`,
        [firm, acme],
        tx,
      ),
    );
    const row = await one<{ status: string; title: string; revision: number; owner_id: string }>(
      "select status, title, revision, owner_id from public.agreements where id = $1",
      [ag],
    );
    expect(row).toEqual({ status: "draft", title: "Retainer", revision: 0, owner_id: SAM });
    const trail = await db.query<{ kind: string; actor_id: string; actor_label: string }>(
      "select kind, actor_id, actor_label from public.agreement_events where agreement_id = $1",
      [ag],
    );
    expect(trail.rows).toEqual([{ kind: "created", actor_id: SAM, actor_label: "sam.ortiz" }]);
    const audit = await db.query("select 1 from public.audit_events where action = 'agreement.created' and target_id = $1", [ag]);
    expect(audit.rows).toHaveLength(1);
  });

  it("can't be made already sent or in a colleague's name", async () => {
    const ag = await asUser(db, SAM, (tx) =>
      id(
        "insert into public.agreements (workspace_id, client_id, status, sent_at, sent_by) values ($1, $2, 'completed', now(), $3) returning id",
        [firm, acme, SAM],
        tx,
      ),
    );
    expect(await one("select status, sent_at, sent_by from public.agreements where id = $1", [ag])).toEqual({
      status: "draft",
      sent_at: null,
      sent_by: null,
    });
    const someoneElse = await refused(
      asUser(db, SAM, (tx) =>
        tx.query("insert into public.agreements (workspace_id, client_id, owner_id) values ($1, $2, $3)", [firm, acme, RACHEL]),
      ),
    );
    expect(someoneElse.code).toBe("42501");
  });

  it("files under the matter's client, refuses another client's matter and a walled one", async () => {
    const ag = await asUser(db, RACHEL, (tx) =>
      id("insert into public.agreements (workspace_id, client_id, matter_id) values ($1, $2, $3) returning id", [firm, acme, acmeMatter], tx),
    );
    expect((await one<{ client_id: string }>("select client_id from public.agreements where id = $1", [ag])).client_id).toBe(acme);
    const wrongClient = await refused(draft(RACHEL, { client: bluefin, matter: acmeMatter }));
    expect(wrongClient.code).toBe("23514");
    const walled = await refused(draft(PRIYA, { client: bluefin, matter: walledMatter }));
    expect(walled.code).toBe("23503");
  });
});

describe("walls", () => {
  it("an agreement on a walled matter, its recipients and its trail are invisible to someone off the matter", async () => {
    const ag = await draft(RACHEL, { client: bluefin, matter: walledMatter, title: "Bluefin NDA" });
    await asUser(db, RACHEL, (tx) =>
      tx.query("insert into public.agreement_recipients (agreement_id, workspace_id, name, email) values ($1, $2, 'Bo Fin', 'bo@bluefin.example')", [ag, firm]),
    );
    const seen = await asUser(db, PRIYA, async (tx) => ({
      agreements: (await tx.query("select 1 from public.agreements where id = $1", [ag])).rows.length,
      index: (await tx.query("select 1 from public.agreement_index where id = $1", [ag])).rows.length,
      recipients: (await tx.query("select 1 from public.agreement_recipients where agreement_id = $1", [ag])).rows.length,
      trail: (await tx.query("select 1 from public.agreement_events where agreement_id = $1", [ag])).rows.length,
    }));
    expect(seen).toEqual({ agreements: 0, index: 0, recipients: 0, trail: 0 });
    const rachel = await asUser(db, RACHEL, (tx) => tx.query<{ recipients: unknown[] }>("select recipients from public.agreement_index where id = $1", [ag]));
    expect(rachel.rows[0]!.recipients).toHaveLength(1);
  });

  it("another firm sees none of the firm's agreements", async () => {
    await draft(RACHEL);
    const seen = await asUser(db, OUTSIDER, (tx) => tx.query("select 1 from public.agreements where workspace_id = $1", [firm]));
    expect(seen.rows).toEqual([]);
  });
});

describe("the lifecycle", () => {
  it("a member's update can't move the status or forge what was sent", async () => {
    const ag = await draft(SAM);
    for (const set of ["status = 'completed'", "content_hash = repeat('a', 64)", "completed_at = now()"]) {
      const e = await refused(asUser(db, SAM, (tx) => tx.query(`update public.agreements set ${set} where id = $1`, [ag])));
      expect(e.code, set).toBe("42501");
    }
  });

  it("each edit of a draft is a revision, and who and when are the database's", async () => {
    const ag = await draft(SAM);
    await asUser(db, SAM, (tx) => tx.query("update public.agreements set variables = '{\"Fee.Retainer\": \"$5,000\"}' where id = $1", [ag]));
    await asUser(db, SAM, (tx) => tx.query("update public.agreements set title = 'Retainer letter' where id = $1", [ag]));
    expect((await one<{ revision: number }>("select revision from public.agreements where id = $1", [ag])).revision).toBe(2);
    const forged = await refused(asUser(db, SAM, (tx) => tx.query("update public.agreements set updated_by = $2 where id = $1", [ag, RACHEL])));
    expect(forged.code).toBe("42501");
  });

  it("a sent agreement's body and recipients are frozen", async () => {
    const ag = await draft(SAM);
    const r = await asUser(db, SAM, (tx) =>
      id("insert into public.agreement_recipients (agreement_id, workspace_id, name, email) values ($1, $2, 'Ada Moss', 'ada@acme.example') returning id", [ag, firm], tx),
    );
    await markSent(ag);
    const edit = await refused(asUser(db, SAM, (tx) => tx.query("update public.agreements set title = 'Changed' where id = $1", [ag])));
    expect([edit.code, edit.hint]).toEqual(["P0001", "agreement_not_draft"]);
    const add = await refused(
      asUser(db, SAM, (tx) =>
        tx.query("insert into public.agreement_recipients (agreement_id, workspace_id, name, email) values ($1, $2, 'X', 'x@acme.example')", [ag, firm]),
      ),
    );
    expect(add.hint).toBe("agreement_not_draft");
    const remove = await refused(asUser(db, SAM, (tx) => tx.query("delete from public.agreement_recipients where id = $1", [r])));
    expect(remove.hint).toBe("agreement_not_draft");
  });

  it("only lawyers send: owners, admins and attorneys", async () => {
    const can = (u: string) =>
      asUser(db, u, (tx) => one<{ ok: boolean }>("select private.agreement_can_send($1) as ok", [firm], tx)).then((r) => r.ok);
    expect([await can(RACHEL), await can(SAM), await can(PRIYA), await can(OUTSIDER)]).toEqual([true, true, false, false]);
  });
});

describe("recipients", () => {
  it("start pending; their signing state and link are never a member's to set", async () => {
    const ag = await draft(SAM);
    const r = await asUser(db, SAM, (tx) =>
      id(
        `insert into public.agreement_recipients (agreement_id, workspace_id, person_id, name, email, status, token_hash)
         values ($1, $2, $3, 'Ada Moss', 'ada@acme.example', 'signed', repeat('b', 64)) returning id`,
        [ag, firm, acmePerson],
        tx,
      ),
    );
    expect(await one("select status, token_hash from public.agreement_recipients where id = $1", [r])).toEqual({ status: "pending", token_hash: null });
    for (const set of ["status = 'signed'", "token_hash = repeat('c', 64)", "completed_at = now()"]) {
      const e = await refused(asUser(db, SAM, (tx) => tx.query(`update public.agreement_recipients set ${set} where id = $1`, [r])));
      expect(e.code, set).toBe("42501");
    }
  });

  it("an email once per agreement, and only people the member can read", async () => {
    const ag = await draft(SAM);
    const add = (email: string, person: string | null = null) =>
      asUser(db, SAM, (tx) =>
        tx.query("insert into public.agreement_recipients (agreement_id, workspace_id, person_id, name, email) values ($1, $2, $3, 'N', $4)", [ag, firm, person, email]),
      );
    await add("ada@acme.example");
    expect((await refused(add("ADA@acme.example"))).code).toBe("23505");
    expect((await refused(add("eve@elsewhere.example", otherPerson))).code).toBe("23503");
  });
});

describe("the trail", () => {
  it("is the database's alone: no member writes, changes or removes a line, even through its own function", async () => {
    const ag = await draft(RACHEL);
    for (const sql of [
      ["insert into public.agreement_events (agreement_id, workspace_id, kind) values ($1, $2, 'signed')", [ag, firm]],
      ["update public.agreement_events set kind = 'signed' where agreement_id = $1", [ag]],
      ["delete from public.agreement_events where agreement_id = $1", [ag]],
      ["select private.agreement_log(a, 'signed') from public.agreements a where a.id = $1", [ag]],
    ] as const) {
      const e = await refused(asUser(db, RACHEL, (tx) => tx.query(sql[0], [...sql[1]])));
      expect(e.code, sql[0]).toBe("42501");
    }
  });
});

describe("removing", () => {
  it("is soft, stamped by the database, restorable, and on the trail", async () => {
    const ag = await draft(SAM);
    const hard = await refused(asUser(db, SAM, (tx) => tx.query("delete from public.agreements where id = $1", [ag])));
    expect(hard.code).toBe("42501");
    await asUser(db, SAM, (tx) => tx.query("update public.agreements set deleted_at = now() where id = $1", [ag]));
    expect((await one<{ deleted_by: string }>("select deleted_by from public.agreements where id = $1", [ag])).deleted_by).toBe(SAM);
    await asUser(db, SAM, (tx) => tx.query("update public.agreements set deleted_at = null where id = $1", [ag]));
    const kinds = await db.query<{ kind: string }>("select kind from public.agreement_events where agreement_id = $1 order by id", [ag]);
    expect(kinds.rows.map((k) => k.kind)).toEqual(["created", "deleted", "restored"]);
    expect((await one<{ revision: number }>("select revision from public.agreements where id = $1", [ag])).revision).toBe(0);
  });

  it("a sent agreement is a record: only a lawyer trashes or restores it, and nobody stamps it edited", async () => {
    const ag = await draft(SAM);
    await markSent(ag);
    const paralegal = await refused(asUser(db, PRIYA, (tx) => tx.query("update public.agreements set deleted_at = now() where id = $1", [ag])));
    expect(paralegal.code).toBe("42501");
    await asUser(db, SAM, (tx) => tx.query("update public.agreements set deleted_at = now() where id = $1", [ag]));
    await asUser(db, SAM, (tx) => tx.query("update public.agreements set deleted_at = null where id = $1", [ag]));
    const before = await one<{ updated_by: string }>("select updated_by from public.agreements where id = $1", [ag]);
    await asUser(db, PRIYA, (tx) => tx.query("select private.agreement_touch($1)", [ag]));
    expect((await one<{ updated_by: string }>("select updated_by from public.agreements where id = $1", [ag])).updated_by).toBe(before.updated_by);
  });
});

describe("filing", () => {
  it("stays where the agreement was made: no move across a wall, or anywhere", async () => {
    // Rachel reads both clients, so it's the move itself that's refused, not the client.
    const ag = await draft(RACHEL);
    const moved = await refused(asUser(db, RACHEL, (tx) => tx.query("update public.agreements set client_id = $2 where id = $1", [ag, bluefin])));
    expect(moved.code).toBe("42501");
  });
});
