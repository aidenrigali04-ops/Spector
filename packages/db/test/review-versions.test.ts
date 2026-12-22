import { beforeAll, describe, expect, it } from "vitest";
import { fileRecord, SEED, writeRecordPages, type SpectorDb } from "../src";
import { createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Phase 5, slice 3: a question changes by a new version. The earlier version keeps its answers, sources and
 * decisions and is closed; the new one takes its place with no answers. Priya is walled off from Ridgeway.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const ridgeway = SEED.matters.ridgewayAcquisition;

let pg: TestPg;
let db: SpectorDb;
let tableId: string;
let first: string;
let second: string;
let v1: string;
let v2: string;
let rowId: string;
let fileId: string;

const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const one = async <T>(who: string, sql: string, params: unknown[] = []) => (await run<T>(who, sql, params)).rows[0]!;
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (err) {
    return (err as { code?: string }).code ?? String(err);
  }
};
const column = (who: string, table: string, question: string, type = "text", choices: string[] | null = null, replaces: string | null = null) =>
  one<{ id: string }>(
    who,
    "insert into public.review_columns (table_id, question, answer_type, choices, replaces) values ($1, $2, $3, $4, $5) returning id::text as id",
    [table, question, type, choices, replaces],
  );
const table = async (name: string) =>
  (await one<{ id: string }>(dana, "insert into public.review_tables (matter_id, workspace_id, name) values ($1, $2, $3) returning id::text as id", [ridgeway, firmId, name])).id;
const answer = (who: string, col: string, text: string) =>
  run(who, "insert into public.review_cells (row_id, column_id, table_id, workspace_id, matter_id, answer) values ($1, $2, $3, $4, $5, $6)", [
    rowId,
    col,
    tableId,
    firmId,
    ridgeway,
    text,
  ]);
const columnRow = (id: string) =>
  one<{ position: number; version: number; question: string; created_by: string; replaces: string | null }>(
    dana,
    "select position, version, question, created_by::text as created_by, replaces::text as replaces from public.review_columns where id = $1",
    [id],
  );

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  const filed = await fileRecord(db, { userId: dana, firmId }, ridgeway, { name: "Purchase agreement.pdf", sha256: "a".repeat(64), bytes: 1000 });
  if (filed.outcome !== "filed") throw new Error(filed.outcome);
  fileId = filed.id;
  await writeRecordPages(db, fileId, [{ pageNo: 1, text: "This Agreement is governed by the laws of Delaware.", textSource: "layer", quality: "ok" }]);
  tableId = await table("Diligence");
  first = (await column(dana, tableId, "Who are the parties?")).id;
  v1 = (await column(dana, tableId, "What law governs?")).id;
  second = (await column(dana, tableId, "Is there a change of control clause?", "yes_no")).id;
  rowId = (
    await one<{ id: string }>(
      dana,
      "insert into public.review_rows (table_id, file_id, workspace_id, matter_id, file_sha256) values ($1, $2, $3, $4, $5) returning id::text as id",
      [tableId, fileId, firmId, ridgeway, "0".repeat(64)],
    )
  ).id;
  await answer(dana, v1, "Delaware");
  const page = (await pg.query<{ id: string }>("select id::text as id from public.evidence_pages where file_id = $1", [fileId])).rows[0]!.id;
  await run(dana, "update public.review_cells set source_page_id = $3, source_start = 42, source_end = 50 where row_id = $1 and column_id = $2", [rowId, v1, page]);
  await run(dana, "insert into public.review_decisions (row_id, column_id, decision) values ($1, $2, 'reviewed')", [rowId, v1]);
}, 120_000);

describe("a new version of a question", () => {
  it("takes the earlier one's place, one version on, by whoever wrote it", async () => {
    v2 = (await column(sam, tableId, "  Which state's law governs the agreement?  ", "choice", ["Delaware", "New York", "Delaware"], v1)).id;
    expect(await columnRow(v2)).toMatchObject({ position: 1, version: 2, question: "Which state's law governs the agreement?", created_by: sam, replaces: v1 });
    // The earlier version reads as it did.
    expect(await columnRow(v1)).toMatchObject({ position: 1, version: 1, question: "What law governs?", created_by: dana, replaces: null });
  });

  it("keeps the earlier answer, its source and its decision, and starts with none of its own", async () => {
    const kept = await one<{ answer: string; source_quote: string; answered_by: string }>(
      dana,
      "select answer, source_quote, answered_by::text as answered_by from public.review_cells where row_id = $1 and column_id = $2",
      [rowId, v1],
    );
    expect(kept).toEqual({ answer: "Delaware", source_quote: "Delaware", answered_by: dana });
    expect((await run(dana, "select 1 from public.review_decisions where row_id = $1 and column_id = $2", [rowId, v1])).rows).toHaveLength(1);
    expect((await run(dana, "select 1 from public.review_cells where column_id = $1", [v2])).rows).toHaveLength(0);
  });

  it("closes the earlier version: no answer, source, decision or clearing", async () => {
    const cell = "where row_id = $1 and column_id = $2";
    expect(await codeOf(run(sam, `update public.review_cells set answer = 'New York' ${cell}`, [rowId, v1]))).toBe("23514");
    expect(await codeOf(run(sam, `update public.review_cells set source_page_id = null, source_start = null, source_end = null ${cell}`, [rowId, v1]))).toBe("23514");
    expect(await codeOf(run(sam, "insert into public.review_decisions (row_id, column_id, decision, reason) values ($1, $2, 'needs_review', 'look')", [rowId, v1]))).toBe("23514");
    // Dropping only the page link, while the page is still there, is a change too.
    expect(await codeOf(run(sam, `update public.review_cells set source_page_id = null ${cell}`, [rowId, v1]))).toBe("23514");
    // An update that changes nothing passes, so the refusals above are about the change.
    expect(await codeOf(run(sam, `update public.review_cells set answer = answer ${cell}`, [rowId, v1]))).toBe("ok");
    expect((await run(sam, `delete from public.review_cells ${cell}`, [rowId, v1])).affectedRows ?? 0).toBe(0);
    expect((await run(dana, `select 1 from public.review_cells ${cell}`, [rowId, v1])).rows).toHaveLength(1);
    // The control: the same writes land on the version the table asks now.
    await answer(sam, v2, "Delaware");
    expect(await codeOf(run(sam, `update public.review_cells set answer = 'New York' ${cell}`, [rowId, v2]))).toBe("ok");
    expect(await codeOf(run(sam, "insert into public.review_decisions (row_id, column_id, decision) values ($1, $2, 'reviewed')", [rowId, v2]))).toBe("ok");
    expect((await run(sam, `delete from public.review_cells ${cell}`, [rowId, v2])).affectedRows).toBe(1);
  });

  it("lets the server drop the page link of a closed cell when the page goes, keeping the copy", async () => {
    await pg.query("delete from public.evidence_pages where file_id = $1", [fileId]);
    const kept = await one<{ source_page_id: string | null; source_quote: string }>(
      dana,
      "select source_page_id::text as source_page_id, source_quote from public.review_cells where row_id = $1 and column_id = $2",
      [rowId, v1],
    );
    expect(kept).toEqual({ source_page_id: null, source_quote: "Delaware" });
  });

  it("is refused when the question was already changed, changes nothing, or is another table's", async () => {
    expect(await codeOf(column(dana, tableId, "Governing law?", "text", null, v1))).toBe("23514");
    expect(await codeOf(column(dana, tableId, "Which state's law governs the agreement?", "choice", ["Delaware", "New York"], v2))).toBe("23514");
    const other = await table("Other");
    expect(await codeOf(column(dana, other, "Governing law?", "text", null, v2))).toBe("23503");
    // In place, never.
    expect(await codeOf(run(dana, "update public.review_columns set question = 'Changed' where id = $1", [v2]))).toBe("42501");
    // A third version follows the second.
    const v3 = (await column(dana, tableId, "Which state's law governs?", "choice", ["Delaware", "New York"], v2)).id;
    expect(await columnRow(v3)).toMatchObject({ position: 1, version: 3, replaces: v2 });
    // The other questions keep their places.
    expect((await columnRow(first)).position).toBe(0);
    expect((await columnRow(second)).position).toBe(2);
  });

  it("doesn't count earlier versions toward the 50 questions a table asks", async () => {
    const t = await table("Full");
    let last = "";
    for (let i = 0; i < 50; i++) last = (await column(dana, t, `Question ${i}`)).id;
    expect(await codeOf(column(dana, t, "One too many"))).toBe("23514");
    expect(await codeOf(column(dana, t, "Question 49, reworded", "text", null, last))).toBe("ok");
    expect(await codeOf(column(dana, t, "Still one too many"))).toBe("23514");
  });

  it("isn't Priya's to make behind the wall, and the versions don't exist for her", async () => {
    expect(await codeOf(column(priya, tableId, "Mine?", "text", null, first))).toBe("23503");
    expect((await run(priya, "select 1 from public.review_columns where table_id = $1", [tableId])).rows).toHaveLength(0);
    // The control: Sam, inside the wall, can.
    expect(await codeOf(column(sam, tableId, "Who are the parties to it?", "text", null, first))).toBe("ok");
  });
});
