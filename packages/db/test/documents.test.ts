import { beforeAll, describe, expect, it } from "vitest";
import {
  asUser,
  createTestDb,
  createUser,
  ON_REAL_POSTGRES,
  type TestPg,
  type TestTx,
} from "./harness";

/*
 * M4 Docs: documents, their per-person state and the starter templates. Hale & Ortiz LLP is
 * synthetic; every name is invented. Walls are in documents-walls.test.ts.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000d1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000d2"; // attorney
const OUTSIDER = "00000000-0000-4000-8000-0000000000df"; // owner of another firm

const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] };
const STARTER_NAMES = [
  "Demand letter",
  "Engagement letter",
  "Lease amendment",
  "Motion to dismiss",
  "Mutual NDA",
];

let db: TestPg;
let firm: string;
let otherFirm: string;
let acme: string;
let bluefin: string;
let acmeMatter: string;
let bluefinMatter: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestTx = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestTx = db) =>
  (await one<{ id: string }>(sql, params, on)).id;

const newClient = (name: string) =>
  id(
    "insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', $2, $3) returning id",
    [firm, name, RACHEL],
  );

// Open to the whole firm (main's matters default to the team only): walls are documents-walls.test.ts's.
const newMatter = (client: string, number: string, name: string) =>
  id(
    "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, $3, $4, 'open', $5, $5) returning id",
    [firm, client, number, name, RACHEL],
  );

/** Creates a document through the function, as the signed-in user of `tx`. */
const create = (
  tx: TestTx,
  opts: {
    client?: string | null;
    matter?: string | null;
    title?: string | null;
    template?: string | null;
  } = {},
) =>
  one<{ document_create: string }>(
    "select public.document_create($1, $2, $3, $4, $5) as document_create",
    [
      firm,
      opts.client === undefined ? acme : opts.client,
      opts.matter ?? null,
      opts.title === undefined ? "Draft" : opts.title,
      opts.template ?? null,
    ],
    tx,
  ).then((r) => r.document_create);

async function rejects(p: Promise<unknown>) {
  return p.then(
    () => {
      throw new Error("expected the statement to be refused");
    },
    (e: Error & { code?: string; detail?: string }) => e,
  );
}

const seedDoc = (title: string) =>
  id(
    "insert into public.documents (workspace_id, client_id, title, owner_id, created_by) values ($1, $2, $3, $4, $4) returning id",
    [firm, acme, title, RACHEL],
  );

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, OUTSIDER, "sam@otherfirm.example");
  await db.query("update public.profiles set display_name = 'Rachel Lee' where id = $1", [RACHEL]);
  await db.query("update public.profiles set display_name = 'Priya Shah' where id = $1", [PRIYA]);

  firm = await id(
    "insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id",
    [RACHEL],
  );
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')",
    [firm, PRIYA],
  );
  otherFirm = await id(
    "insert into public.workspaces (kind, name, created_by) values ('org', 'Other Firm PLLC', $1) returning id",
    [OUTSIDER],
  );

  acme = await newClient("Acme Corp");
  bluefin = await newClient("Bluefin Ltd");
  acmeMatter = await newMatter(acme, "2001.001", "Office lease renewal");
  bluefinMatter = await newMatter(bluefin, "2002.001", "Supply agreement");

  // On a real Postgres every table is emptied before the file runs, the migration's starters too:
  // stand-ins with the same names take their place.
  if (ON_REAL_POSTGRES) {
    for (const name of STARTER_NAMES) {
      await db.query(
        `insert into public.document_templates (name, source, content, body_text)
         select $1, 'spector', $2::jsonb, $1
         where not exists (select 1 from public.document_templates where source = 'spector' and name = $1)`,
        [
          name,
          JSON.stringify({
            type: "doc",
            content: [
              { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: name }] },
            ],
          }),
        ],
      );
    }
  }
}, 60_000);

describe("documents", () => {
  it("another firm's member sees no documents, no state and no firm templates, and can't create one under the firm's client", async () => {
    const kept = await seedDoc("Kept");
    await db.query(
      "insert into public.document_user_state (document_id, workspace_id, user_id, starred) values ($1, $2, $3, true)",
      [kept, firm, RACHEL],
    );
    await db.query(
      "insert into public.document_templates (workspace_id, name, source, content) values ($1, 'Firm NDA', 'firm', $2)",
      [firm, JSON.stringify(EMPTY_DOC)],
    );

    await asUser(db, OUTSIDER, async (tx) => {
      expect((await tx.query("select 1 from public.documents")).rows).toHaveLength(0);
      expect((await tx.query("select 1 from public.document_index")).rows).toHaveLength(0);
      expect((await tx.query("select 1 from public.document_user_state")).rows).toHaveLength(0);
      expect(
        (await tx.query("select 1 from public.document_templates where source = 'firm'")).rows,
      ).toHaveLength(0);
      // The starters are everyone's.
      expect(
        (await tx.query("select 1 from public.document_templates where source = 'spector'")).rows,
      ).toHaveLength(5);
    });
    await asUser(db, OUTSIDER, async (tx) => {
      // Under the firm's client, in the firm's workspace: a client they can't read fails like a missing one.
      const inFirm = await rejects(
        tx.query("select public.document_create($1, $2, null, 'x', null)", [firm, acme]),
      );
      expect(inFirm.code).toBe("23503");
    });
    await asUser(db, OUTSIDER, async (tx) => {
      // Under the firm's client, in their own workspace: not the same firm.
      const inOwn = await rejects(
        tx.query("select public.document_create($1, $2, null, 'x', null)", [otherFirm, acme]),
      );
      expect(inOwn.code).toBe("23503");
    });
    expect((await db.query("select 1 from public.documents where title = 'x'")).rows).toHaveLength(
      0,
    );
  });

  it("a member creates a blank document filed on a matter, and its client is the matter's client", async () => {
    await asUser(db, RACHEL, async (tx) => {
      const d = await create(tx, { client: null, matter: acmeMatter, title: "Lease memo" });
      const row = await one<{
        client_id: string;
        matter_id: string;
        content: unknown;
        revision: number;
        owner_id: string;
        body_text: string;
      }>(
        "select client_id, matter_id, content, revision, owner_id, body_text from public.documents where id = $1",
        [d],
        tx,
      );
      expect(row.client_id).toBe(acme);
      expect(row.matter_id).toBe(acmeMatter);
      expect(row.content).toEqual(EMPTY_DOC);
      expect(row.revision).toBe(0);
      expect(row.owner_id).toBe(RACHEL);
      expect(row.body_text).toBe("");
      const idx = await one<{
        client_name: string;
        matter_number: string;
        matter_title: string;
        owner_name: string;
      }>(
        "select client_name, matter_number, matter_title, owner_name from public.document_index where id = $1",
        [d],
        tx,
      );
      expect(idx).toEqual({
        client_name: "Acme Corp",
        matter_number: "2001.001",
        matter_title: "Office lease renewal",
        owner_name: "Rachel Lee",
      });
    });
  });

  it("filing on a matter of another client is refused, and moving to a matter moves the client too", async () => {
    await asUser(db, RACHEL, async (tx) => {
      const refused = await rejects(
        tx.query("select public.document_create($1, $2, $3, 'x', null)", [
          firm,
          acme,
          bluefinMatter,
        ]),
      );
      expect(refused.code).toBe("23514");
    });
    await asUser(db, RACHEL, async (tx) => {
      const d = await create(tx, { client: acme });
      await tx.query("select public.document_move($1, null, $2)", [d, bluefinMatter]);
      const row = await one<{ client_id: string; matter_id: string }>(
        "select client_id, matter_id from public.documents where id = $1",
        [d],
        tx,
      );
      expect(row).toEqual({ client_id: bluefin, matter_id: bluefinMatter });
      // Moving to a client alone unfiles the matter.
      await tx.query("select public.document_move($1, $2, null)", [d, acme]);
      const after = await one<{ client_id: string; matter_id: string | null }>(
        "select client_id, matter_id from public.documents where id = $1",
        [d],
        tx,
      );
      expect(after).toEqual({ client_id: acme, matter_id: null });
    });
  });

  it("document_save with a stale revision raises stale and leaves the newer content", async () => {
    await asUser(db, RACHEL, async (tx) => {
      const d = await create(tx);
      const first = await one<{ document_save: number }>(
        "select public.document_save($1, 0, $2, 'one') as document_save",
        [d, JSON.stringify(EMPTY_DOC)],
        tx,
      );
      expect(first.document_save).toBe(1);
      const newer = {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "newer" }] }],
      };
      await tx.query("select public.document_save($1, 1, $2, 'newer')", [d, JSON.stringify(newer)]);
      await tx.query("savepoint s");
      const err = await rejects(
        tx.query("select public.document_save($1, 1, $2, 'older')", [d, JSON.stringify(EMPTY_DOC)]),
      );
      expect(err.code).toBe("P0001");
      expect(err.message).toBe("stale");
      const detail = JSON.parse(err.detail!);
      expect(detail.revision).toBe(2);
      expect(detail.updated_by_name).toBe("Rachel Lee");
      expect(typeof detail.updated_at).toBe("string");
      await tx.query("rollback to savepoint s");
      const row = await one<{ content: unknown; body_text: string; revision: number }>(
        "select content, body_text, revision from public.documents where id = $1",
        [d],
        tx,
      );
      expect(row).toEqual({ content: newer, body_text: "newer", revision: 2 });
    });
  });

  it('titles: empty and spaces become "Untitled document", 300 characters are cut to 200, markup is kept as text', async () => {
    await asUser(db, RACHEL, async (tx) => {
      const d = await create(tx, { title: "" });
      const title = (sql: string, params: unknown[]) =>
        one<{ t: string }>(sql, params, tx).then((r) => r.t);
      expect(await title("select title as t from public.documents where id = $1", [d])).toBe(
        "Untitled document",
      );
      expect(await title("select public.document_rename($1, '   ') as t", [d])).toBe(
        "Untitled document",
      );
      expect(await title("select public.document_rename($1, $2) as t", [d, "x".repeat(300)])).toBe(
        "x".repeat(200),
      );
      expect(
        await title("select public.document_rename($1, $2) as t", [d, "  <b>Bold</b> & co  "]),
      ).toBe("<b>Bold</b> & co");
      expect(
        await title("select title as t from public.documents where id = $1", [
          await create(tx, { title: null }),
        ]),
      ).toBe("Untitled document");
    });
  });

  it("star and last opened are per person: Priya doesn't see Rachel's star", async () => {
    const d = await seedDoc("Shared");
    await db.query(
      "insert into public.document_user_state (document_id, workspace_id, user_id, starred, last_opened_at) values ($1, $2, $3, true, now())",
      [d, firm, RACHEL],
    );
    await asUser(db, RACHEL, async (tx) => {
      const mine = await one<{ starred: boolean; my_last_opened_at: string | null }>(
        "select starred, my_last_opened_at from public.document_index where id = $1",
        [d],
        tx,
      );
      expect(mine.starred).toBe(true);
      expect(mine.my_last_opened_at).not.toBeNull();
      await tx.query("select public.document_star($1, false)", [d]);
      await tx.query("select public.document_star($1, true)", [d]);
      await tx.query("select public.document_opened($1)", [d]);
      expect(
        (await tx.query("select 1 from public.document_user_state where document_id = $1", [d]))
          .rows,
      ).toHaveLength(1);
    });
    await asUser(db, PRIYA, async (tx) => {
      const theirs = await one<{ starred: boolean; my_last_opened_at: string | null }>(
        "select starred, my_last_opened_at from public.document_index where id = $1",
        [d],
        tx,
      );
      expect(theirs).toEqual({ starred: false, my_last_opened_at: null });
      expect((await tx.query("select 1 from public.document_user_state")).rows).toHaveLength(0);
      // Nor can she write a row for Rachel.
      const forged = await rejects(
        tx.query(
          "insert into public.document_user_state (document_id, workspace_id, user_id, starred) values ($1, $2, $3, true)",
          [d, firm, RACHEL],
        ),
      );
      expect(forged.message).toMatch(/row-level security/);
    });
  });

  it("a removed document leaves document_index for others' default reads, shows with deleted_at, restores within 30 days and not after", async () => {
    const d = await seedDoc("Doomed");
    await asUser(db, RACHEL, async (tx) => {
      await tx.query("select public.document_remove($1)", [d]);
      const row = await one<{ deleted_at: string | null; deleted_by_name: string | null }>(
        "select deleted_at, deleted_by_name from public.document_index where id = $1",
        [d],
        tx,
      );
      expect(row.deleted_at).not.toBeNull();
      expect(row.deleted_by_name).toBe("Rachel Lee");
      // The home filters on deleted_at is null.
      expect(
        (
          await tx.query(
            "select 1 from public.document_index where id = $1 and deleted_at is null",
            [d],
          )
        ).rows,
      ).toHaveLength(0);
      await tx.query("select public.document_restore($1)", [d]);
      expect(
        (
          await tx.query(
            "select 1 from public.document_index where id = $1 and deleted_at is null",
            [d],
          )
        ).rows,
      ).toHaveLength(1);
    });
    // Age a removal with an update as the server (no signed-in user, so the 30 days don't apply).
    await db.query(
      "update public.documents set deleted_at = now() - interval '29 days', deleted_by = $2 where id = $1",
      [d, RACHEL],
    );
    await asUser(db, PRIYA, async (tx) => {
      await tx.query("select public.document_restore($1)", [d]);
      expect(await one("select deleted_at from public.documents where id = $1", [d], tx)).toEqual({
        deleted_at: null,
      });
    });
    await db.query(
      "update public.documents set deleted_at = now() - interval '31 days', deleted_by = $2 where id = $1",
      [d, RACHEL],
    );
    await asUser(db, PRIYA, async (tx) => {
      const err = await rejects(tx.query("select public.document_restore($1)", [d]));
      expect(err.code).toBe("P0001");
      expect(err.message).toBe("expired");
    });
    // Removal and restore write the audit log.
    await asUser(db, RACHEL, async (tx) => {
      const e = await create(tx, { title: "Audited" });
      await tx.query("select public.document_remove($1)", [e]);
      await tx.query("select public.document_restore($1)", [e]);
      const acts = await tx.query<{ action: string }>(
        "select action from public.audit_events where target_id = $1",
        [e],
      );
      expect(acts.rows.map((r) => r.action).sort()).toEqual([
        "document.deleted",
        "document.restored",
      ]);
    });
  });

  it("audit lines carry the document's matter and client, so the log follows its walls", async () => {
    await asUser(db, RACHEL, async (tx) => {
      const d = await create(tx, {
        client: null,
        matter: acmeMatter,
        title: "Walled by its matter",
      });
      await tx.query("select public.document_remove($1)", [d]);
      await tx.query("select public.document_restore($1)", [d]);
      await tx.query("select public.document_move($1, null, $2)", [d, bluefinMatter]);
      await tx.query("select public.document_move($1, $2, null)", [d, acme]);
      const lines = await tx.query<{
        action: string;
        matter_id: string | null;
        client_id: string | null;
      }>(
        "select action, matter_id, client_id from public.audit_events where target_id = $1 order by id",
        [d],
      );
      expect(lines.rows).toEqual([
        { action: "document.deleted", matter_id: acmeMatter, client_id: acme },
        { action: "document.restored", matter_id: acmeMatter, client_id: acme },
        // A move is two lines: one behind where the document was, one behind where it went.
        { action: "document.moved", matter_id: acmeMatter, client_id: acme },
        { action: "document.moved", matter_id: bluefinMatter, client_id: bluefin },
        // Taken off its matter: it left the matter, and went to the client alone.
        { action: "document.moved", matter_id: bluefinMatter, client_id: bluefin },
        { action: "document.moved", matter_id: null, client_id: acme },
      ]);
      // On a client alone, the line carries the client.
      const e = await create(tx, { client: acme, title: "On the client" });
      await tx.query("select public.document_remove($1)", [e]);
      expect(
        await one(
          "select matter_id, client_id from public.audit_events where target_id = $1",
          [e],
          tx,
        ),
      ).toEqual({ matter_id: null, client_id: acme });
    });
  });

  // On a real Postgres every table is emptied before a file runs, the starters too.
  it.skipIf(ON_REAL_POSTGRES)(
    "the starters ship with the migrations: five of them, each with its real text",
    async () => {
      const starters = await db.query<{
        name: string;
        workspace_id: string | null;
        first: string;
        heading: string;
        body_text: string;
        same_text: boolean;
      }>(
        `select t.name, t.workspace_id, t.content -> 'content' -> 0 ->> 'type' as first,
              t.content -> 'content' -> 0 -> 'content' -> 0 ->> 'text' as heading, t.body_text,
              -- Its merge fields read as their names in brackets: the text nodes are the rest.
              regexp_replace(replace(t.body_text, E'\\n', ''), '\\[[^]]*\\]', '', 'g') = (select string_agg(x.v #>> '{}', '' order by x.n)
                from jsonb_path_query(t.content, 'strict $.**.text') with ordinality x (v, n)) as same_text
       from public.document_templates t where t.source = 'spector' order by t.name`,
      );
      expect(starters.rows.map((r) => r.name)).toEqual(STARTER_NAMES);
      for (const s of starters.rows) {
        expect(s.workspace_id).toBeNull();
        expect(s, s.name).toMatchObject({ first: "heading", heading: s.name, same_text: true });
        // The text, not a placeholder: a heading and pages of it.
        expect(s.body_text.startsWith(`${s.name}\n`), s.name).toBe(true);
        expect(s.body_text.length, s.name).toBeGreaterThan(2000);
      }
      const nda = starters.rows.find((r) => r.name === "Mutual NDA")!;
      expect(nda.body_text).toContain("This Mutual Non-Disclosure Agreement");
    },
  );

  it("creating from a Spector starter copies its content and its text, and counts as one of the firm's uses only", async () => {
    const starter = await one<{ id: string }>(
      "select id from public.document_templates where source = 'spector' and name = 'Mutual NDA'",
    );
    const names = await db.query<{ name: string }>(
      "select name from public.document_templates where source = 'spector' order by name",
    );
    expect(names.rows.map((r) => r.name)).toEqual(STARTER_NAMES);
    // No count is shared between firms: there's nothing global to read.
    const global = await rejects(db.query("select use_count from public.document_templates"));
    expect(global.code).toBe("42703");
    await asUser(db, PRIYA, async (tx) => {
      // The starter's text rewritten, as the server would, for this transaction only.
      await tx.exec("reset role");
      await tx.query(
        "update public.document_templates set body_text = 'Mutual Non-Disclosure Agreement between José and the firm' where id = $1",
        [starter.id],
      );
      await tx.exec("set local role authenticated");
      // Named by the template when no title is given; its text comes with it, in the same write.
      const d = await create(tx, { template: starter.id, title: null });
      const row = await one<{
        same: boolean;
        first: string;
        template_id: string;
        owner_id: string;
        title: string;
        body_text: string;
        found: boolean;
      }>(
        `select d.content = t.content as same, d.content -> 'content' -> 0 ->> 'type' as first, d.template_id, d.owner_id,
                d.title, d.body_text, d.search_text like '%jose%' as found
         from public.documents d join public.document_templates t on t.id = d.template_id where d.id = $1`,
        [d],
        tx,
      );
      expect(row).toEqual({
        same: true,
        first: "heading",
        template_id: starter.id,
        owner_id: PRIYA,
        title: "Mutual NDA",
        body_text: "Mutual Non-Disclosure Agreement between José and the firm",
        found: true,
      });
      const uses = await tx.query<{ workspace_id: string; uses: number }>(
        "select workspace_id, uses from public.document_template_uses where template_id = $1",
        [starter.id],
      );
      expect(uses.rows).toEqual([{ workspace_id: firm, uses: 1 }]);
      // Another firm's member, in the same moment, sees none of it: their own firm hasn't used it.
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [OUTSIDER]);
      expect((await tx.query("select 1 from public.document_template_uses")).rows).toHaveLength(0);
    });
    // The starter is as it was: the rewrite went with the transaction.
    const after = await one<{ body_text: string }>(
      "select body_text from public.document_templates where id = $1",
      [starter.id],
    );
    expect(after.body_text).not.toContain("José");
  });

  it("a starter is one of a kind by its name, while a firm may name its own template the same", async () => {
    const twin = await rejects(
      db.query(
        "insert into public.document_templates (name, source, content) values ('Mutual NDA', 'spector', $1)",
        [JSON.stringify(EMPTY_DOC)],
      ),
    );
    expect(twin.code).toBe("23505");
    await asUser(db, RACHEL, async (tx) => {
      await tx.exec("reset role");
      await tx.query(
        "insert into public.document_templates (workspace_id, name, source, content) values ($1, 'Mutual NDA', 'firm', $2)",
        [firm, JSON.stringify(EMPTY_DOC)],
      );
      await tx.exec("set local role authenticated");
      expect(
        (
          await tx.query<{ source: string }>(
            "select source from public.document_templates where name = 'Mutual NDA' order by source",
          )
        ).rows,
      ).toEqual([{ source: "firm" }, { source: "spector" }]);
    });
  });

  it("who owns a document isn't a member's to change, and is always one of the firm's people", async () => {
    const d = await seedDoc("Owned");
    const handTo = (tx: TestTx, to: string) =>
      rejects(tx.query("update public.documents set owner_id = $2 where id = $1", [d, to]));
    // Not to a colleague, not to someone outside the firm, and not to oneself.
    for (const to of [PRIYA, OUTSIDER]) {
      await asUser(db, RACHEL, async (tx) => expect((await handTo(tx, to)).code).toBe("42501"));
    }
    await asUser(db, PRIYA, async (tx) => expect((await handTo(tx, PRIYA)).code).toBe("42501"));
    // The server may hand it to a colleague (a transfer, later), never to someone outside the firm, and
    // nothing is made in an outsider's name.
    expect((await handTo(db, OUTSIDER)).code).toBe("23503");
    const made = await rejects(
      db.query(
        "insert into public.documents (workspace_id, client_id, title, owner_id, created_by) values ($1, $2, 'Theirs', $3, $4)",
        [firm, acme, OUTSIDER, RACHEL],
      ),
    );
    expect(made.code).toBe("23503");
    await db.query("update public.documents set owner_id = $2 where id = $1", [d, PRIYA]);
    expect(await one("select owner_id from public.documents where id = $1", [d])).toEqual({
      owner_id: PRIYA,
    });
  });

  it("moving a document is audited where it was and where it went, each line naming only its own place", async () => {
    await asUser(db, RACHEL, async (tx) => {
      const d = await create(tx, { client: acme, title: "Filed wrong" });
      await tx.query("select public.document_move($1, null, $2)", [d, bluefinMatter]);
      const moved = await tx.query<{ summary: string; detail: unknown; actor_id: string }>(
        "select summary, detail, actor_id from public.audit_events where target_id = $1 and action = 'document.moved' order by id",
        [d],
      );
      expect(moved.rows).toEqual([
        {
          summary: "Moved the document Filed wrong from Acme Corp",
          actor_id: RACHEL,
          detail: { from: { client_id: acme, matter_id: null } },
        },
        {
          summary: "Moved the document Filed wrong to 2002.001 · Supply agreement",
          actor_id: RACHEL,
          detail: { to: { client_id: bluefin, matter_id: bluefinMatter } },
        },
      ]);
      // Renaming or saving isn't a move.
      await tx.query("select public.document_rename($1, 'Filed right')", [d]);
      await tx.query("select public.document_save($1, 0, $2, 'text')", [
        d,
        JSON.stringify(EMPTY_DOC),
      ]);
      expect(
        (
          await tx.query(
            "select 1 from public.audit_events where target_id = $1 and action = 'document.moved'",
            [d],
          )
        ).rows,
      ).toHaveLength(2);
    });
  });

  it("moving to another firm's matter is refused, and the document stays where it was", async () => {
    const theirClient = await id(
      "insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Their Client', $2) returning id",
      [otherFirm, OUTSIDER],
    );
    const theirMatter = await id(
      "insert into public.matters (workspace_id, client_id, number, name, lead_id, created_by) values ($1, $2, '9001.001', 'Theirs', $3, $3) returning id",
      [otherFirm, theirClient, OUTSIDER],
    );
    const d = await seedDoc("Stays home");
    for (const client of [null, acme, theirClient]) {
      await asUser(db, RACHEL, async (tx) => {
        const err = await rejects(
          tx.query("select public.document_move($1, $2, $3)", [d, client, theirMatter]),
        );
        expect(err.code).toBe("23503");
      });
    }
    expect(
      await one("select client_id, matter_id from public.documents where id = $1", [d]),
    ).toEqual({ client_id: acme, matter_id: null });
  });

  it("nothing new is filed under a deleted client or on a deleted matter", async () => {
    const gone = await newClient("Gone Ltd");
    const goneMatter = await newMatter(acme, "2001.091", "Closed out");
    const kept = await seedDoc("Filed before");
    await db.query("update public.documents set client_id = $2 where id = $1", [kept, gone]);
    await db.query("update public.clients set deleted_at = now(), deleted_by = $2 where id = $1", [
      gone,
      RACHEL,
    ]);
    await db.query("update public.matters set deleted_at = now(), deleted_by = $2 where id = $1", [
      goneMatter,
      RACHEL,
    ]);
    const refused = async (sql: string, params: unknown[]) =>
      asUser(db, RACHEL, async (tx) => {
        const err = await rejects(tx.query(sql, params));
        expect(err.code).toBe("23514");
      });
    await refused("select public.document_create($1, $2, null, 'x', null)", [firm, gone]);
    await refused("select public.document_create($1, null, $2, 'x', null)", [firm, goneMatter]);
    const d = await seedDoc("Moving");
    await refused("select public.document_move($1, $2, null)", [d, gone]);
    await refused("select public.document_move($1, null, $2)", [d, goneMatter]);
    // A copy of a document under a deleted client would be a new one there.
    await refused("select public.document_copy($1)", [kept]);
    await asUser(db, RACHEL, async (tx) => {
      // What's already filed there can still be read, renamed, saved and moved away.
      await tx.query("select public.document_rename($1, 'Still here')", [kept]);
      await tx.query("select public.document_save($1, 0, $2, 'text')", [
        kept,
        JSON.stringify(EMPTY_DOC),
      ]);
      await tx.query("select public.document_move($1, $2, null)", [kept, acme]);
    });
  });

  it("a member can't put a colleague's name, or another time, on a change or a removal", async () => {
    await asUser(db, RACHEL, async (tx) => {
      // Made directly, claiming Priya changed and removed it years ago, at revision 7.
      const d = await id(
        `insert into public.documents (workspace_id, client_id, title, owner_id, created_by, updated_by, created_at, updated_at, revision, deleted_at, deleted_by)
         values ($1, $2, 'Forged', $3, $3, $4, '2020-01-01', '2020-01-01', 7, '2020-01-02', $4) returning id`,
        [firm, acme, RACHEL, PRIYA],
        tx,
      );
      const row = await one<{
        updated_by: string;
        recent: boolean;
        revision: number;
        deleted_at: string | null;
        deleted_by: string | null;
      }>(
        `select updated_by, created_at > now() - interval '1 minute' and updated_at > now() - interval '1 minute' as recent,
                revision, deleted_at, deleted_by from public.documents where id = $1`,
        [d],
        tx,
      );
      expect(row).toEqual({
        updated_by: RACHEL,
        recent: true,
        revision: 0,
        deleted_at: null,
        deleted_by: null,
      });
      // A change of who or when alone is refused; with a real change, the database says who and when.
      for (const set of [
        "updated_by = $2",
        "updated_at = '2020-01-01'",
        "created_at = '2020-01-01'",
      ]) {
        await tx.query("savepoint s");
        const err = await rejects(
          tx.query(
            `update public.documents set ${set} where id = $1`,
            set.includes("$2") ? [d, PRIYA] : [d],
          ),
        );
        expect(err.code).toBe("42501");
        await tx.query("rollback to savepoint s");
      }
      await tx.query(
        "update public.documents set body_text = 'edited', updated_by = $2, updated_at = '2020-01-01' where id = $1",
        [d, PRIYA],
      );
      expect(
        await one(
          "select updated_by, updated_at > now() - interval '1 minute' as recent from public.documents where id = $1",
          [d],
          tx,
        ),
      ).toEqual({ updated_by: RACHEL, recent: true });
    });
  });

  it("a save names its attempt, and a refusal names the attempt that made the newer revision", async () => {
    const mine = "00000000-0000-4000-8000-00000000a001";
    const next = "00000000-0000-4000-8000-00000000a002";
    await asUser(db, RACHEL, async (tx) => {
      const d = await create(tx);
      const saved = await one<{ r: number }>(
        "select public.document_save($1, 0, $2, 'one', $3) as r",
        [d, JSON.stringify(EMPTY_DOC), mine],
        tx,
      );
      expect(saved.r).toBe(1);
      // The answer was lost: the next save still names revision 0, and is told the newer one is its own.
      await tx.query("savepoint s");
      const err = await rejects(
        tx.query("select public.document_save($1, 0, $2, 'two', $3)", [
          d,
          JSON.stringify(EMPTY_DOC),
          next,
        ]),
      );
      expect(err.message).toBe("stale");
      expect(JSON.parse(err.detail!)).toMatchObject({ revision: 1, save_id: mine });
      await tx.query("rollback to savepoint s");
      // Named again at revision 1, it saves.
      expect(
        (
          await one<{ r: number }>(
            "select public.document_save($1, 1, $2, 'two', $3) as r",
            [d, JSON.stringify(EMPTY_DOC), next],
            tx,
          )
        ).r,
      ).toBe(2);
    });
  });

  it("titles sort as people read them: case and accents aside, and numbers by their value", async () => {
    await asUser(db, RACHEL, async (tx) => {
      for (const t of ["Exhibit 10", "exhibit 2", "Éxhibit 3", "Exhibit 1a", "Brief"])
        await create(tx, { title: t });
      const sorted = await tx.query<{ title: string }>(
        "select title from public.document_index where title in ('Exhibit 10', 'exhibit 2', 'Éxhibit 3', 'Exhibit 1a', 'Brief') order by title_key, id",
      );
      expect(sorted.rows.map((r) => r.title)).toEqual([
        "Brief",
        "Exhibit 1a",
        "exhibit 2",
        "Éxhibit 3",
        "Exhibit 10",
      ]);
    });
  });

  it('search_text folds accents and case: "jose" matches a body containing "José"', async () => {
    await asUser(db, RACHEL, async (tx) => {
      const d = await create(tx, { title: "Notes" });
      await tx.query("select public.document_save($1, 0, $2, 'Call with JOSÉ Álvarez')", [
        d,
        JSON.stringify(EMPTY_DOC),
      ]);
      const hit = await tx.query(
        "select 1 from public.document_index where id = $1 and search_text like '%jose%'",
        [d],
      );
      expect(hit.rows).toHaveLength(1);
      const hit2 = await tx.query(
        "select 1 from public.document_index where id = $1 and search_text like '%alvarez%'",
        [d],
      );
      expect(hit2.rows).toHaveLength(1);
    });
  });

  it("every Docs table and view is closed to anonymous visitors, and members may call every document function", async () => {
    const closed = await db.query<{ name: string; anon: boolean }>(
      `select n, has_table_privilege('anon', n, 'select') or has_table_privilege('anon', n, 'insert')
                 or has_table_privilege('anon', n, 'update') or has_table_privilege('anon', n, 'delete') as anon
       from unnest(array['public.documents', 'public.document_user_state', 'public.document_templates',
                         'public.document_index', 'public.document_template_uses',
                         'public.document_locks', 'public.document_edit_requests',
                         'public.document_style_defaults', 'public.document_images',
                         'public.document_comments', 'public.document_comment_reactions',
                         'public.document_versions', 'public.document_shares']) n`,
    );
    expect(closed.rows.filter((r) => r.anon)).toEqual([]);
    const fns = await db.query<{ fn: string; member: boolean; anon: boolean; definer: boolean }>(
      `select p.oid::regprocedure::text as fn, has_function_privilege('authenticated', p.oid, 'execute') as member,
              has_function_privilege('anon', p.oid, 'execute') as anon, p.prosecdef as definer
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'document\\_%' order by p.oid::regprocedure::text collate "C"`,
    );
    expect(fns.rows.map((r) => r.fn)).toEqual([
      "document_comment_add(uuid,jsonb,text,uuid[],uuid)",
      "document_comment_delete(uuid)",
      "document_comment_edit(uuid,text,uuid[])",
      "document_comment_react(uuid,text,boolean)",
      "document_comment_reply(uuid,text,uuid[])",
      "document_comment_resolve(uuid,boolean)",
      "document_comments_reanchor(uuid,jsonb)",
      "document_copy(uuid)",
      "document_create(uuid,uuid,uuid,text,uuid)",
      "document_edit_answer(uuid,boolean)",
      "document_edit_request(uuid)",
      "document_general_access(uuid,text)",
      "document_image_add(uuid,text,integer,text,integer,integer)",
      "document_image_copy(uuid,uuid)",
      "document_image_discard(uuid)",
      "document_lock_acquire(uuid)",
      "document_lock_release(uuid)",
      "document_lock_renew(uuid)",
      "document_move(uuid,uuid,uuid)",
      "document_opened(uuid)",
      "document_page_setup(uuid,jsonb)",
      "document_remove(uuid)",
      "document_rename(uuid,text)",
      "document_restore(uuid)",
      "document_save(uuid,integer,jsonb,text,uuid)",
      "document_share(uuid,uuid,text)",
      "document_star(uuid,boolean)",
      "document_style_defaults_clear(uuid)",
      "document_style_defaults_save(uuid,jsonb)",
      "document_template_approve(uuid)",
      "document_template_remove(uuid)",
      "document_template_save(uuid,text,text,text)",
      "document_version_name(uuid,text)",
      "document_version_name_current(uuid,text)",
      "document_version_seal(uuid)",
    ]);
    // Members and anonymous callers may call every one (a missing grant crashed the Postgres 17 image), and each
    // refuses inside, as main's are: an anonymous caller reaches no table, and the lease's functions answer it
    // not_found (document-locks.test.ts).
    expect(fns.rows.every((r) => r.member)).toBe(true);
    expect(fns.rows.filter((r) => !r.anon)).toEqual([]);
  });

  it("no function a member calls writes the audit log: only the documents' definer trigger does", async () => {
    const writers = await db.query<{ fn: string; definer: boolean; trigger: boolean }>(
      `select p.oid::regprocedure::text as fn, p.prosecdef as definer, p.prorettype = 'trigger'::regtype as trigger
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private') and (p.proname like 'doc%' or p.proname like 'audit_doc%')
         and p.prosrc like '%private.audit(%'
       order by 1`,
    );
    expect(writers.rows).toEqual([
      { fn: "private.audit_document()", definer: true, trigger: true },
    ]);
  });

  it("the dropped pieces are gone: no matter-follow trigger, no template counter, no 4-argument save", async () => {
    const gone = await one<{ follow: boolean; bump: boolean; save4: boolean }>(
      `select to_regprocedure('private.doc_follow_matter()') is not null as follow,
              to_regprocedure('private.doc_bump_template(uuid)') is not null as bump,
              to_regprocedure('public.document_save(uuid, integer, jsonb, text)') is not null as save4`,
    );
    expect(gone).toEqual({ follow: false, bump: false, save4: false });
  });
});
