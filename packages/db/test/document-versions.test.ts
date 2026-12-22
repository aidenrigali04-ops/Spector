import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { createTestDb, seedTestFirm, type TestPg, type TestTx } from "./harness";

/**
 * Version history (M4 Slice 5), on the seeded firm (Marrow & Lisle). Bellhaven's contract dispute is open to Dana,
 * Sam and Priya; the Ridgeway acquisition is walled and Priya is walled off it. Each stretch of one person's editing
 * is one version, as Google Docs groups them; a name closes a version; versions are read as their document is.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;

let pg: TestPg;

const text = (words: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: words }] }] });

async function one<T>(sql: string, params: unknown[], on: TestTx = pg): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}

/** As a signed-in member, kept. A statement that fails keeps nothing. */
async function kept<T>(who: string, fn: (tx: TestTx) => Promise<T>): Promise<T> {
  let result!: T;
  let failed: { error: unknown } | null = null;
  await pg
    .transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who]);
      try {
        result = await fn(tx);
      } catch (error) {
        failed = { error };
        throw error;
      }
    })
    .catch((error: unknown) => {
      throw failed ? failed.error : error;
    });
  return result;
}

const outcome = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string; message?: string }) => `${e.code ?? "no code"} ${e.message ?? ""}`.trim(),
  );

const newDoc = (matter = SEED.matters.contractDispute, client = SEED.clients.bellhaven, words = "First draft.") =>
  one<{ id: string }>(
    "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by, content, body_text) values ($1, $2, $3, 'Demand', $4, $4, $5, $6) returning id",
    [firm, client, matter, dana, JSON.stringify(text(words)), words],
  ).then((r) => r.id);

/** Saves `words` as `who`, at the document's revision now. */
async function save(who: string, doc: string, words: string) {
  const { revision } = await one<{ revision: number }>("select revision from public.documents where id = $1", [doc]);
  await kept(who, (tx) =>
    tx.query("select public.document_save($1, $2, $3::jsonb, $4)", [doc, revision, JSON.stringify(text(words)), words]),
  );
}

/** The document's versions, newest first: whose, the text, the name. */
const versions = (doc: string) =>
  pg
    .query<{ author_id: string | null; body_text: string; name: string | null }>(
      "select author_id, body_text, name from public.document_versions where document_id = $1 order by saved_at desc, started_at desc",
      [doc],
    )
    .then((r) => r.rows);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
}, 60_000);

describe("document versions", () => {
  it("a new document's text is its first version, and one person's saves in a stretch are one version", async () => {
    const doc = await newDoc();
    expect(await versions(doc)).toEqual([{ author_id: null, body_text: "First draft.", name: null }]);
    await save(dana, doc, "Second draft.");
    await save(dana, doc, "Third draft.");
    expect(await versions(doc)).toEqual([
      { author_id: dana, body_text: "Third draft.", name: null },
      { author_id: null, body_text: "First draft.", name: null },
    ]);
    // Someone else's save starts a version of theirs; so does Dana's after a pause of more than 30 minutes.
    await save(sam, doc, "Sam's draft.");
    await pg.query("update public.document_versions set saved_at = saved_at - interval '31 minutes' where document_id = $1", [doc]);
    await save(sam, doc, "Sam, later.");
    expect((await versions(doc)).map((v) => [v.author_id, v.body_text])).toEqual([
      [sam, "Sam, later."],
      [sam, "Sam's draft."],
      [dana, "Third draft."],
      [null, "First draft."],
    ]);
    // A save that leaves the text as it was keeps no version, even someone else's.
    await save(dana, doc, "Sam, later.");
    expect(await versions(doc)).toHaveLength(4);
  });

  it("a named version is never added to; naming the current text names the newest; an empty name takes it off", async () => {
    const doc = await newDoc();
    await save(dana, doc, "Sent to the client.");
    const named = await kept(dana, (tx) =>
      one<{ id: string }>("select public.document_version_name_current($1, $2) id", [doc, "  Sent to client  "], tx),
    );
    expect((await versions(doc))[0]).toMatchObject({ body_text: "Sent to the client.", name: "Sent to client" });
    await save(dana, doc, "After the call.");
    expect((await versions(doc)).map((v) => [v.body_text, v.name])).toEqual([
      ["After the call.", null],
      ["Sent to the client.", "Sent to client"],
      ["First draft.", null],
    ]);
    await kept(sam, (tx) => tx.query("select public.document_version_name($1, $2)", [named.id, ""]));
    expect(await one("select name, named_by, named_at from public.document_versions where id = $1", [named.id.toString()])).toEqual({
      name: null,
      named_by: null,
      named_at: null,
    });
    expect(await outcome(kept(dana, (tx) => tx.query("select public.document_version_name($1, $2)", [named.id, "x".repeat(101)])))).toMatch(/^23514/);
  });

  it("a sealed version (before a restore) isn't added to: the next save, even the same person's, is a version", async () => {
    const doc = await newDoc();
    await save(dana, doc, "Before the restore.");
    const sealed = await kept(dana, (tx) => one<{ id: string }>("select public.document_version_seal($1) id", [doc], tx));
    expect((await versions(doc))[0]).toMatchObject({ body_text: "Before the restore." });
    await save(dana, doc, "First draft.");
    await save(dana, doc, "First draft, edited.");
    expect((await versions(doc)).map((v) => v.body_text)).toEqual(["First draft, edited.", "Before the restore.", "First draft."]);
    expect(await one("select sealed from public.document_versions where id = $1", [sealed.id])).toEqual({ sealed: true });
    expect(await outcome(kept(priya, (tx) => tx.query("select public.document_version_seal($1)", [doc])))).toBe("ok");
    const secret = await newDoc(SEED.matters.ridgewayAcquisition, SEED.clients.ridgeway);
    expect(await outcome(kept(priya, (tx) => tx.query("select public.document_version_seal($1)", [secret])))).toBe("P0002 not_found");
  });

  it("versions are read as their document is: walled off, there are none, and none can be named", async () => {
    const secret = await newDoc(SEED.matters.ridgewayAcquisition, SEED.clients.ridgeway, "Secret terms.");
    const [{ id }] = (await pg.query<{ id: string }>("select id from public.document_versions where document_id = $1", [secret])).rows;
    expect(await kept(sam, (tx) => tx.query("select id from public.document_versions where document_id = $1", [secret]).then((r) => r.rows.length))).toBe(1);
    expect(await kept(priya, (tx) => tx.query("select id from public.document_versions where document_id = $1", [secret]).then((r) => r.rows.length))).toBe(0);
    expect(await outcome(kept(priya, (tx) => tx.query("select public.document_version_name($1, 'Mine')", [id])))).toBe("P0002 not_found");
    expect(await outcome(kept(priya, (tx) => tx.query("select public.document_version_name_current($1, 'Mine')", [secret])))).toBe("P0002 not_found");
  });

  it("nobody writes versions but the database; the trash keeps them to read; deleting the document takes them", async () => {
    const doc = await newDoc();
    const [{ id }] = (await pg.query<{ id: string }>("select id from public.document_versions where document_id = $1", [doc])).rows;
    for (const sql of [
      "insert into public.document_versions (workspace_id, document_id, title, content) values ($1, $2, 'x', '{}'::jsonb)",
      "update public.document_versions set name = 'Mine' where document_id = $2 and $1::uuid is not null",
      "delete from public.document_versions where document_id = $2 and $1::uuid is not null",
    ])
      expect(await outcome(kept(dana, (tx) => tx.query(sql, [firm, doc])))).toMatch(/^42501/);
    await pg.query("update public.documents set deleted_at = now(), deleted_by = $2 where id = $1", [doc, dana]);
    expect(await kept(dana, (tx) => tx.query("select id from public.document_versions where document_id = $1", [doc]).then((r) => r.rows.length))).toBe(1);
    expect(await outcome(kept(dana, (tx) => tx.query("select public.document_version_name($1, 'Mine')", [id])))).toBe("P0001 removed");
    await pg.query("delete from public.documents where id = $1", [doc]);
    expect(await versions(doc)).toEqual([]);
  });
});
