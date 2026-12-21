import { beforeAll, describe, expect, it } from "vitest";
import { fileRecord, removeRecord, SEED, type SpectorDb } from "../src";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Phase 5, slice 1: review tables filled in by hand. A table, its questions, document rows and cells follow the
 * matter's wall (Priya is walled off from Ridgeway); a row is a live record on the same matter, pinned to its
 * SHA-256; an answer fits its question's type; a cell records who answered and when; a question doesn't change
 * in place.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const ridgeway = SEED.matters.ridgewayAcquisition;
const lease = SEED.matters.leaseRenewal;
const MISSING = "0badc0de-0000-4000-8000-000000000000";
const sha = (c: string) => c.repeat(64);

let pg: TestPg;
let db: SpectorDb;
let recordA: string;
let recordB: string;
let leaseRecord: string;
let tableId: string;
const cols = { text: "", yesNo: "", date: "", number: "", choice: "" };
let rowA: string;

/** Runs as `who` and commits (asUser rolls back: it is for reads and refusals). */
const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const one = async <T>(who: string, sql: string, params: unknown[] = []) => (await run<T>(who, sql, params)).rows[0]!;
const pgCode = (err: unknown) => (err as { code?: string }).code;
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (err) {
    return pgCode(err) ?? String(err);
  }
};

const file = async (matterId: string, name: string, c: string) => {
  const r = await fileRecord(db, { userId: dana, firmId }, matterId, { name, sha256: sha(c), bytes: 1000 });
  if (r.outcome !== "filed") throw new Error(r.outcome);
  return r.id;
};

const addColumn = (who: string, question: string, type: string, choices: string[] | null = null) =>
  one<{ id: string }>(
    who,
    "insert into public.review_columns (table_id, question, answer_type, choices) values ($1, $2, $3, $4) returning id::text as id",
    [tableId, question, type, choices],
  );

const answer = (who: string, row: string, column: string, value: string) =>
  one<{ answer: string; answered_by: string }>(
    who,
    `insert into public.review_cells (row_id, column_id, table_id, workspace_id, matter_id, answer)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (row_id, column_id) do update set answer = excluded.answer
     returning answer, answered_by::text as answered_by`,
    [row, column, tableId, firmId, ridgeway, value],
  );

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  recordA = await file(ridgeway, "Purchase agreement.pdf", "a");
  recordB = await file(ridgeway, "Disclosure schedule.pdf", "b");
  leaseRecord = await file(lease, "Lease.pdf", "c");
  tableId = (
    await one<{ id: string }>(
      dana,
      "insert into public.review_tables (matter_id, workspace_id, name) values ($1, $2, '  Diligence review ') returning id::text as id",
      [ridgeway, firmId],
    )
  ).id;
  cols.text = (await addColumn(dana, "Who are the parties?", "text")).id;
  cols.yesNo = (await addColumn(dana, "Is there a change-of-control clause?", "yes_no")).id;
  cols.date = (await addColumn(dana, "Effective date", "date")).id;
  cols.number = (await addColumn(dana, "Purchase price", "number")).id;
  cols.choice = (await addColumn(dana, "Governing law", "choice", ["Delaware", " New York ", "Delaware", ""])).id;
  rowA = (
    await one<{ id: string }>(
      dana,
      "insert into public.review_rows (table_id, file_id, workspace_id, matter_id, file_sha256) values ($1, $2, $3, $4, $5) returning id::text as id",
      [tableId, recordA, firmId, ridgeway, sha("0")],
    )
  ).id;
}, 120_000);

describe("a review table", () => {
  it("takes its matter's firm, its maker and a trimmed name, and leaves an audit line", async () => {
    const t = await one<{ name: string; created_by: string; workspace_id: string }>(
      dana,
      "select name, created_by::text as created_by, workspace_id::text as workspace_id from public.review_tables where id = $1",
      [tableId],
    );
    expect(t).toEqual({ name: "Diligence review", created_by: dana, workspace_id: firmId });
    const audit = await pg.query<{ action: string }>(
      "select action from public.audit_events where target_type = 'review_table' and target_id = $1",
      [tableId],
    );
    expect(audit.rows.map((r) => r.action)).toEqual(["review_table.created"]);
  });

  it("is renamed, and nothing else about it changes", async () => {
    await run(sam, "update public.review_tables set name = 'Diligence' where id = $1", [tableId]);
    expect((await one<{ name: string }>(dana, "select name from public.review_tables where id = $1", [tableId])).name).toBe("Diligence");
    expect(await codeOf(asUser(pg, dana, (tx) => tx.query("update public.review_tables set matter_id = $2 where id = $1", [tableId, lease])))).toBe(
      "23514",
    );
    expect(await codeOf(asUser(pg, dana, (tx) => tx.query("delete from public.review_tables where id = $1", [tableId])))).toBe("42501");
  });

  it("on a walled matter fails for Priya exactly as on a missing one", async () => {
    const make = (m: string) =>
      codeOf(asUser(pg, priya, (tx) => tx.query("insert into public.review_tables (matter_id, workspace_id, name) values ($1, $2, 'x')", [m, firmId])));
    expect(await make(ridgeway)).toBe("23503");
    expect(await make(MISSING)).toBe("23503");
  });
});

describe("questions", () => {
  it("go last, at version 1, and a choice question keeps its choices in order without repeats or blanks", async () => {
    const r = await asUser(pg, dana, (tx) =>
      tx.query<{ position: number; version: number; choices: string[] | null }>(
        "select position, version, choices from public.review_columns where table_id = $1 order by position",
        [tableId],
      ),
    );
    expect(r.rows.map((c) => c.position)).toEqual([0, 1, 2, 3, 4]);
    expect(r.rows.every((c) => c.version === 1)).toBe(true);
    expect(r.rows[4]!.choices).toEqual(["Delaware", "New York"]);
  });

  it("refuse choices on a non-choice question and none on a choice question", async () => {
    expect(await codeOf(addColumn(dana, "Q", "text", ["a"]))).toBe("23514");
    expect(await codeOf(addColumn(dana, "Q", "choice", [" "]))).toBe("23514");
    expect(await codeOf(addColumn(dana, "Q", "choice", null))).toBe("23514");
    expect(await codeOf(addColumn(dana, "Q", "rating"))).toBe("23514");
  });

  it("never change in place", async () => {
    expect(
      await codeOf(asUser(pg, dana, (tx) => tx.query("update public.review_columns set question = 'Other' where id = $1", [cols.text]))),
    ).toBe("42501");
  });
});

describe("document rows", () => {
  it("pin the record's SHA-256 as it is, whatever the request says", async () => {
    const r = await one<{ file_sha256: string; added_by: string }>(
      dana,
      "select file_sha256, added_by::text as added_by from public.review_rows where id = $1",
      [rowA],
    );
    expect(r).toEqual({ file_sha256: sha("a"), added_by: dana });
  });

  it("refuse a record from another matter, one already on the table, and a removed one", async () => {
    const add = (fileId: string) =>
      codeOf(
        asUser(pg, dana, (tx) =>
          tx.query("insert into public.review_rows (table_id, file_id, workspace_id, matter_id, file_sha256) values ($1, $2, $3, $4, $5)", [
            tableId,
            fileId,
            firmId,
            ridgeway,
            sha("0"),
          ]),
        ),
      );
    expect(await add(leaseRecord)).toBe("23503");
    expect(await add(recordA)).toBe("23505");
    const removed = await file(ridgeway, "Old draft.pdf", "d");
    expect(await removeRecord(db, { userId: dana, firmId }, removed)).toBe("ok");
    expect(await add(removed)).toBe("23514");
    expect(await add(recordB)).toBe("ok");
  });
});

describe("cells", () => {
  it("take answers that fit the question, cleaned", async () => {
    expect((await answer(dana, rowA, cols.text, "  Ridgeway Holdings LLC and Bluefin Corp ")).answer).toBe("Ridgeway Holdings LLC and Bluefin Corp");
    expect((await answer(dana, rowA, cols.yesNo, "Yes")).answer).toBe("yes");
    expect((await answer(dana, rowA, cols.date, "2026-03-01")).answer).toBe("2026-03-01");
    expect((await answer(dana, rowA, cols.number, "12500000.50")).answer).toBe("12500000.50");
    expect((await answer(dana, rowA, cols.choice, "New York")).answer).toBe("New York");
  });

  it("refuse answers that don't fit", async () => {
    for (const [col, value] of [
      [cols.text, "   "],
      [cols.yesNo, "maybe"],
      [cols.date, "2026-02-30"],
      [cols.date, "03/01/2026"],
      [cols.number, "12,000"],
      [cols.choice, "Texas"],
    ] as const) {
      expect(await codeOf(answer(dana, rowA, col, value)), `${value}`).toBe("23514");
    }
  });

  it("record who answered last and when", async () => {
    const before = await one<{ answered_at: Date }>(dana, "select answered_at from public.review_cells where row_id = $1 and column_id = $2", [
      rowA,
      cols.text,
    ]);
    const r = await answer(sam, rowA, cols.text, "Ridgeway Holdings LLC");
    expect(r).toEqual({ answer: "Ridgeway Holdings LLC", answered_by: sam });
    const after = await one<{ answered_at: Date }>(dana, "select answered_at from public.review_cells where row_id = $1 and column_id = $2", [
      rowA,
      cols.text,
    ]);
    expect(new Date(after.answered_at).getTime()).toBeGreaterThanOrEqual(new Date(before.answered_at).getTime());
  });

  it("refuse a row and a question from different tables", async () => {
    const other = await one<{ id: string }>(
      dana,
      "insert into public.review_tables (matter_id, workspace_id, name) values ($1, $2, 'Other') returning id::text as id",
      [ridgeway, firmId],
    );
    const q = await one<{ id: string }>(
      dana,
      "insert into public.review_columns (table_id, question, answer_type) values ($1, 'Q', 'text') returning id::text as id",
      [other.id],
    );
    expect(await codeOf(answer(dana, rowA, q.id, "x"))).toBe("23503");
  });

  it("are cleared by deleting them", async () => {
    await run(dana, "delete from public.review_cells where row_id = $1 and column_id = $2", [rowA, cols.choice]);
    const r = await asUser(pg, dana, (tx) => tx.query("select 1 from public.review_cells where row_id = $1 and column_id = $2", [rowA, cols.choice]));
    expect(r.rows).toHaveLength(0);
  });
});

describe("the wall", () => {
  it("hides every part of a walled matter's tables from Priya", async () => {
    for (const t of ["review_tables", "review_columns", "review_rows", "review_cells"]) {
      const r = await asUser(pg, priya, (tx) => tx.query(`select 1 from public.${t} where matter_id = $1`, [ridgeway]));
      expect(r.rows, t).toHaveLength(0);
    }
  });

  it("refuses Priya's writes the way a missing table or row is refused", async () => {
    expect(
      await codeOf(asUser(pg, priya, (tx) => tx.query("insert into public.review_columns (table_id, question, answer_type) values ($1, 'Q', 'text')", [tableId]))),
    ).toBe("23503");
    expect(
      await codeOf(asUser(pg, priya, (tx) => tx.query("insert into public.review_columns (table_id, question, answer_type) values ($1, 'Q', 'text')", [MISSING]))),
    ).toBe("23503");
    expect(await codeOf(answer(priya, rowA, cols.text, "x"))).toBe("23503");
    const upd = await asUser(pg, priya, (tx) => tx.query("update public.review_cells set answer = 'x' where row_id = $1", [rowA]));
    expect(upd.affectedRows ?? 0).toBe(0);
    const del = await asUser(pg, priya, (tx) => tx.query("delete from public.review_cells where row_id = $1", [rowA]));
    expect(del.affectedRows ?? 0).toBe(0);
  });

  it("lets Priya make a table on an open matter with its records", async () => {
    const t = await one<{ id: string }>(
      priya,
      "insert into public.review_tables (matter_id, workspace_id, name) values ($1, $2, 'Lease terms') returning id::text as id",
      [lease, firmId],
    );
    expect(
      await codeOf(
        asUser(pg, priya, (tx) =>
          tx.query("insert into public.review_rows (table_id, file_id, workspace_id, matter_id, file_sha256) values ($1, $2, $3, $4, $5)", [
            t.id,
            leaseRecord,
            firmId,
            lease,
            sha("0"),
          ]),
        ),
      ),
    ).toBe("ok");
  });
});
