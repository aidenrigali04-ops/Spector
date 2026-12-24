import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { createTestDb, seedTestFirm, type TestPg, type TestTx } from "./harness";

/*
 * The firm's templates (M4 Docs, Slice 6a): Save as template, an admin's approval, removal, and who sees a waiting
 * one. On the seeded firm Dana is the owner (an admin), Sam an attorney and Priya a paralegal, walled off the
 * Ridgeway acquisition. Each test is one rolled-back transaction in which people take turns.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;
const MISSING = "0badc0de-0000-4000-8000-000000000000";

const LETTER = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Dear " },
        { type: "mergeField", attrs: { key: "Client.Name" } },
        { type: "text", text: "," },
      ],
    },
  ],
};
const WITH_IMAGE = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "image", attrs: { imageId: MISSING, alt: "", width: 10, height: 10 } }] }],
};
const WITH_SUGGESTION = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [{ type: "text", text: "Proposed", marks: [{ type: "insertion", attrs: { id: 1, author: sam } }] }],
    },
  ],
};

let pg: TestPg;
let letter: string; // on the contract dispute, open to the firm
let walled: string; // on the Ridgeway acquisition, which Priya can't see
let pictured: string;
let suggested: string;

const ROLLBACK = Symbol("rollback");

class Scene {
  constructor(readonly tx: TestTx) {}

  as = async (who: string | null) => {
    await this.tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who ?? ""]);
  };

  one = async <T>(sql: string, params: unknown[] = []): Promise<T> => (await this.tx.query<T>(sql, params)).rows[0]!;

  /** The error a statement fails with (its SQLSTATE and message), or "ok"; the transaction carries on. */
  refusal = async (sql: string, params: unknown[] = []): Promise<string> => {
    await this.tx.query("savepoint s");
    try {
      await this.tx.query(sql, params);
      await this.tx.query("release savepoint s");
      return "ok";
    } catch (err) {
      await this.tx.query("rollback to savepoint s");
      const e = err as { code?: string; message?: string };
      return `${e.code} ${e.message}`;
    }
  };

  save = async (doc: string, name: string, category = "correspondence", description = "") =>
    (
      await this.one<{ id: string }>("select public.document_template_save($1, $2, $3, $4) as id", [
        doc,
        name,
        category,
        description,
      ])
    ).id;

  /** The firm's templates the signed-in person sees, by name. */
  seen = async () =>
    (
      await this.tx.query<{ name: string; status: string }>(
        "select name, status from public.document_templates where workspace_id = $1 order by name",
        [firm],
      )
    ).rows;
}

async function scene(fn: (s: Scene) => Promise<void>): Promise<void> {
  await pg
    .transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await fn(new Scene(tx));
      throw ROLLBACK;
    })
    .catch((err) => {
      if (err !== ROLLBACK) throw err;
    });
}

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  const insert = async (client: string, matter: string, title: string, content: object) =>
    (
      await pg.query<{ id: string }>(
        `insert into public.documents (workspace_id, client_id, matter_id, title, content, body_text, owner_id, created_by)
         values ($1, $2, $3, $4, $5::jsonb, 'Dear [Client name],', $6, $6) returning id`,
        [firm, client, matter, title, JSON.stringify(content), dana],
      )
    ).rows[0]!.id;
  letter = await insert(SEED.clients.bellhaven, SEED.matters.contractDispute, "Templates: letter", LETTER);
  walled = await insert(SEED.clients.ridgeway, SEED.matters.ridgewayAcquisition, "Templates: walled", LETTER);
  pictured = await insert(SEED.clients.bellhaven, SEED.matters.contractDispute, "Templates: image", WITH_IMAGE);
  suggested = await insert(SEED.clients.bellhaven, SEED.matters.contractDispute, "Templates: suggestion", WITH_SUGGESTION);
}, 120_000);

describe("Save as template", () => {
  it("copies the document's saved text and fields; an admin's is approved at once, anyone else's waits", async () => {
    await scene(async (s) => {
      await s.as(dana);
      const mine = await s.save(letter, "  Client letter  ", "correspondence", "A short letter.");
      const row = await s.one<Record<string, unknown>>(
        "select name, source, category, description, status, content, body_text, created_by, approved_by, approved_at is not null as approved from public.document_templates where id = $1",
        [mine],
      );
      expect(row).toMatchObject({
        name: "Client letter",
        source: "firm",
        category: "correspondence",
        description: "A short letter.",
        status: "approved",
        content: LETTER,
        body_text: "Dear [Client name],",
        created_by: dana,
        approved_by: dana,
        approved: true,
      });

      await s.as(sam);
      const his = await s.save(letter, "Sam's letter");
      expect(
        await s.one("select status, approved_by from public.document_templates where id = $1", [his]),
      ).toEqual({ status: "pending", approved_by: null });
    });
  });

  it("refuses a bad name or category, a name the firm has, images and open suggestions", async () => {
    await scene(async (s) => {
      await s.as(sam);
      expect(await s.refusal("select public.document_template_save($1, '   ', 'other', '')", [letter])).toMatch(/^22023 invalid/);
      expect(await s.refusal("select public.document_template_save($1, $2, 'other', '')", [letter, "x".repeat(121)])).toMatch(
        /^22023 invalid/,
      );
      expect(await s.refusal("select public.document_template_save($1, 'A', 'recipes', '')", [letter])).toMatch(/^22023 invalid/);
      expect(await s.refusal("select public.document_template_save($1, 'A', null, '')", [letter])).toMatch(/^22023 invalid/);
      expect(await s.refusal("select public.document_template_save($1, 'A', 'other', $2)", [letter, "d".repeat(301)])).toMatch(
        /^22023 invalid/,
      );
      await s.save(letter, "Demand");
      expect(await s.refusal("select public.document_template_save($1, 'DEMAND', 'other', '')", [letter])).toMatch(
        /^23505 name_taken/,
      );
      expect(await s.refusal("select public.document_template_save($1, 'B', 'other', '')", [pictured])).toMatch(/^22023 has_images/);
      expect(await s.refusal("select public.document_template_save($1, 'C', 'other', '')", [suggested])).toMatch(
        /^22023 has_suggestions/,
      );
      // A starter's name is fine: the firm's own may share one.
      expect(await s.refusal("select public.document_template_save($1, 'Mutual NDA', 'other', '')", [letter])).toBe("ok");
    });
  });

  it("a document the caller can't open, one in the trash, or no one signed in: not found", async () => {
    await scene(async (s) => {
      await s.as(priya);
      expect(await s.refusal("select public.document_template_save($1, 'W', 'other', '')", [walled])).toMatch(/^P0002 not_found/);
      expect(await s.refusal("select public.document_template_save($1, 'W', 'other', '')", [MISSING])).toMatch(/^P0002 not_found/);
      await s.as(dana);
      await s.tx.query("select public.document_remove($1)", [letter]);
      expect(await s.refusal("select public.document_template_save($1, 'T', 'other', '')", [letter])).toMatch(/^P0002 not_found/);
      await s.as(null);
      expect(await s.refusal("select public.document_template_save($1, 'N', 'other', '')", [pictured])).toMatch(/^P0002 not_found/);
    });
  });

  it("nobody writes templates directly", async () => {
    await scene(async (s) => {
      await s.as(dana);
      expect(
        await s.refusal(
          "insert into public.document_templates (workspace_id, name, source, content) values ($1, 'X', 'firm', '{}'::jsonb)",
          [firm],
        ),
      ).toMatch(/^42501/);
      const id = await s.save(letter, "Locked");
      expect(await s.refusal("update public.document_templates set status = 'pending' where id = $1", [id])).toMatch(/^42501/);
      expect(await s.refusal("delete from public.document_templates where id = $1", [id])).toMatch(/^42501/);
    });
  });
});

describe("approval", () => {
  it("a waiting template is seen only by its maker and the admins; once approved, by everyone, who can start from it", async () => {
    await scene(async (s) => {
      await s.as(sam);
      const waiting = await s.save(letter, "Waiting letter");
      expect(await s.seen()).toEqual([{ name: "Waiting letter", status: "pending" }]);
      // Its maker starts from it, to try it out.
      expect(
        await s.refusal("select public.document_create($1, null, $2, null, $3)", [firm, SEED.matters.contractDispute, waiting]),
      ).toBe("ok");

      await s.as(priya);
      expect(await s.seen()).toEqual([]);
      expect(
        await s.refusal("select public.document_create($1, null, $2, null, $3)", [firm, SEED.matters.contractDispute, waiting]),
      ).toMatch(/^P0002 not_found/);
      // She can't approve it, nor learn it exists.
      expect(await s.refusal("select public.document_template_approve($1)", [waiting])).toMatch(/^P0002 not_found/);

      await s.as(dana);
      expect(await s.seen()).toEqual([{ name: "Waiting letter", status: "pending" }]);
      await s.tx.query("select public.document_template_approve($1)", [waiting]);
      expect(
        await s.one(
          "select status, approved_by, approved_at is not null as approved from public.document_templates where id = $1",
          [waiting],
        ),
      ).toEqual({ status: "approved", approved_by: dana, approved: true });
      // Approving it again changes nothing.
      expect(await s.refusal("select public.document_template_approve($1)", [waiting])).toBe("ok");

      await s.as(priya);
      expect(await s.seen()).toEqual([{ name: "Waiting letter", status: "approved" }]);
      expect(
        await s.refusal("select public.document_create($1, null, $2, null, $3)", [firm, SEED.matters.contractDispute, waiting]),
      ).toBe("ok");
    });
  });

  it("only an admin approves: the maker is told no; a starter or a missing one is not found", async () => {
    await scene(async (s) => {
      await s.as(sam);
      const waiting = await s.save(letter, "Self-approved?");
      expect(await s.refusal("select public.document_template_approve($1)", [waiting])).toMatch(/^42501 forbidden/);
      expect(await s.refusal("select public.document_template_approve($1)", ["d0c57a27-0000-4000-8000-000000000001"])).toMatch(
        /^P0002 not_found/,
      );
      await s.as(dana);
      expect(await s.refusal("select public.document_template_approve($1)", [MISSING])).toMatch(/^P0002 not_found/);
      await s.as(null);
      expect(await s.refusal("select public.document_template_approve($1)", [waiting])).toMatch(/^P0002 not_found/);
    });
  });
});

describe("removal", () => {
  it("its maker or an admin removes a firm template; documents made from it keep their text", async () => {
    await scene(async (s) => {
      await s.as(sam);
      const his = await s.save(letter, "Sam's");
      const made = (
        await s.one<{ id: string }>("select public.document_create($1, null, $2, null, $3) as id", [
          firm,
          SEED.matters.contractDispute,
          his,
        ])
      ).id;
      await s.as(dana);
      await s.tx.query("select public.document_template_approve($1)", [his]);

      // Priya sees it now, but it isn't hers to remove.
      await s.as(priya);
      expect(await s.refusal("select public.document_template_remove($1)", [his])).toMatch(/^42501 forbidden/);

      await s.as(sam);
      await s.tx.query("select public.document_template_remove($1)", [his]);
      expect(await s.seen()).toEqual([]);
      expect(
        await s.one("select template_id, content from public.documents where id = $1", [made]),
      ).toEqual({ template_id: null, content: LETTER });

      await s.as(dana);
      const hers = await s.save(letter, "Dana's");
      await s.as(sam);
      expect(await s.refusal("select public.document_template_remove($1)", [hers])).toMatch(/^42501 forbidden/);
      await s.as(dana);
      await s.tx.query("select public.document_template_remove($1)", [hers]);
      expect(await s.refusal("select public.document_template_remove($1)", ["d0c57a27-0000-4000-8000-000000000002"])).toMatch(
        /^P0002 not_found/,
      );
    });
  });

  it("an admin removes someone's waiting template; others can't find it", async () => {
    await scene(async (s) => {
      await s.as(sam);
      const waiting = await s.save(letter, "Draft template");
      await s.as(priya);
      expect(await s.refusal("select public.document_template_remove($1)", [waiting])).toMatch(/^P0002 not_found/);
      await s.as(dana);
      await s.tx.query("select public.document_template_remove($1)", [waiting]);
      expect(await s.seen()).toEqual([]);
    });
  });
});

describe("Spector's starters", () => {
  it("are approved, in a category, with merge fields for the client", async () => {
    // On a real Postgres the harness truncates migration rows; the starters are checked on PGlite by seed-docs.test.
    const rows = (
      await pg.query<{ status: string; category: string; fields: boolean }>(
        `select status, category, jsonb_path_exists(content, '$.** ? (@.type == "mergeField")') as fields
         from public.document_templates where source = 'spector'`,
      )
    ).rows;
    for (const r of rows) expect(r).toMatchObject({ status: "approved", fields: true });
    expect(new Set(rows.map((r) => r.category)).size).toBe(rows.length);
  });
});
