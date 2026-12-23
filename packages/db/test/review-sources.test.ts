import { beforeAll, describe, expect, it } from "vitest";
import { fileRecord, removeRecord, SEED, writeRecordPages, type SpectorDb } from "../src";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Phase 5, slice 2: a cell's answer links to a page and passage of its row's record, copied when linked so a changed
 * source reads as stale; review decisions are append-only; who answered changes only with the answer. Priya is
 * walled off from Ridgeway.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const ridgeway = SEED.matters.ridgewayAcquisition;
const MISSING = "0badc0de-0000-4000-8000-000000000000";
const PAGE_ONE = "This Agreement is made between Ridgeway Holdings LLC and Bluefin Corp.";
const PAGE_TWO = "Governing law. This Agreement is governed by the laws of Delaware.";

let pg: TestPg;
let db: SpectorDb;
let fileA: string;
let fileB: string;
let tableId: string;
let question: string;
let rowA: string;
let rowB: string;
let pageA1: string;
let pageB1: string;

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
const file = async (name: string, c: string, pages: string[]) => {
  const r = await fileRecord(db, { userId: dana, firmId }, ridgeway, { name, sha256: c.repeat(64), bytes: 1000 });
  if (r.outcome !== "filed") throw new Error(r.outcome);
  await writeRecordPages(
    db,
    r.id,
    pages.map((text, i) => ({ pageNo: i + 1, text, textSource: "layer" as const, quality: "ok" as const })),
  );
  return r.id;
};
const pageId = async (fileId: string, no: number) =>
  (await pg.query<{ id: string }>("select id::text as id from public.evidence_pages where file_id = $1 and page_no = $2", [fileId, no])).rows[0]!.id;
const link = (who: string, row: string, page: string | null, start: number | null, end: number | null) =>
  run(who, "update public.review_cells set source_page_id = $3, source_start = $4, source_end = $5 where row_id = $1 and column_id = $2", [
    row,
    question,
    page,
    start,
    end,
  ]);
const cell = (row: string) =>
  one<{
    answer: string;
    answered_by: string;
    answered_at: Date;
    source_page_no: number | null;
    source_quote: string | null;
    source_linked_by: string | null;
    source_page_id: string | null;
  }>(
    dana,
    `select answer, answered_by::text as answered_by, answered_at, source_page_no, source_quote,
            source_linked_by::text as source_linked_by, source_page_id::text as source_page_id
     from public.review_cells where row_id = $1 and column_id = $2`,
    [row, question],
  );
const decide = (who: string, row: string, column: string | null, decision: string, reason: string | null = null) =>
  run(who, "insert into public.review_decisions (row_id, column_id, decision, reason) values ($1, $2, $3, $4)", [row, column, decision, reason]);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  fileA = await file("Purchase agreement.pdf", "a", [PAGE_ONE, PAGE_TWO]);
  fileB = await file("Disclosure schedule.pdf", "b", ["Schedule 1. Bluefin Corp is the buyer."]);
  pageA1 = await pageId(fileA, 1);
  pageB1 = await pageId(fileB, 1);
  tableId = (
    await one<{ id: string }>(dana, "insert into public.review_tables (matter_id, workspace_id, name) values ($1, $2, 'Diligence') returning id::text as id", [
      ridgeway,
      firmId,
    ])
  ).id;
  question = (
    await one<{ id: string }>(
      dana,
      "insert into public.review_columns (table_id, question, answer_type) values ($1, 'Who are the parties?', 'text') returning id::text as id",
      [tableId],
    )
  ).id;
  const addRow = async (fileId: string) =>
    (
      await one<{ id: string }>(
        dana,
        "insert into public.review_rows (table_id, file_id, workspace_id, matter_id, file_sha256) values ($1, $2, $3, $4, $5) returning id::text as id",
        [tableId, fileId, firmId, ridgeway, "0".repeat(64)],
      )
    ).id;
  rowA = await addRow(fileA);
  rowB = await addRow(fileB);
  for (const row of [rowA, rowB])
    await run(dana, "insert into public.review_cells (row_id, column_id, table_id, workspace_id, matter_id, answer) values ($1, $2, $3, $4, $5, 'Ridgeway and Bluefin')", [
      row,
      question,
      tableId,
      firmId,
      ridgeway,
    ]);
}, 120_000);

describe("a cell's source", () => {
  it("links a span of its own record's page, copied as it is now, by whoever linked it", async () => {
    const before = await cell(rowA);
    const start = PAGE_ONE.indexOf("Ridgeway");
    await link(sam, rowA, pageA1, start, PAGE_ONE.length - 1);
    const after = await cell(rowA);
    expect(after).toMatchObject({
      source_page_no: 1,
      source_quote: "Ridgeway Holdings LLC and Bluefin Corp",
      source_linked_by: sam,
      // Linking isn't answering: the answer's author and time stay.
      answered_by: dana,
    });
    expect(new Date(after.answered_at).getTime()).toBe(new Date(before.answered_at).getTime());
  });

  it("refuses another record's page, a span outside the page, and an empty passage", async () => {
    expect(await codeOf(link(dana, rowA, pageB1, 0, 5))).toBe("23503");
    expect(await codeOf(link(dana, rowA, MISSING, 0, 5))).toBe("23503");
    expect(await codeOf(link(dana, rowA, pageA1, 10, 10_000))).toBe("23514");
    expect(await codeOf(link(dana, rowA, pageA1, 20, 10))).toBe("23514");
    const space = PAGE_ONE.indexOf(" ");
    expect(await codeOf(link(dana, rowA, pageA1, space, space + 1))).toBe("23514");
  });

  it("keeps its copy when the answer changes, and the answer records its new author", async () => {
    await run(sam, "update public.review_cells set answer = 'Ridgeway Holdings LLC and Bluefin Corp' where row_id = $1 and column_id = $2", [rowA, question]);
    expect(await cell(rowA)).toMatchObject({ answered_by: sam, source_quote: "Ridgeway Holdings LLC and Bluefin Corp" });
  });

  it("keeps its page number and copy when the page is read again, so the change shows", async () => {
    await link(dana, rowB, pageB1, 12, 38);
    expect((await cell(rowB)).source_quote).toBe("Bluefin Corp is the buyer.");
    // The server reads the record again: its page comes back with other text.
    await pg.query("delete from public.evidence_pages where file_id = $1", [fileB]);
    await writeRecordPages(db, fileB, [{ pageNo: 1, text: "Schedule 1. Ridgeway Holdings LLC is the seller.", textSource: "ocr", quality: "ok" }]);
    const after = await cell(rowB);
    expect(after).toMatchObject({ source_page_id: null, source_page_no: 1, source_quote: "Bluefin Corp is the buyer." });
  });

  it("unlinks", async () => {
    await link(dana, rowB, null, null, null);
    expect(await cell(rowB)).toMatchObject({ source_page_no: null, source_quote: null, source_linked_by: null });
  });

  it("records when its source last changed, on a link and an unlink, and no member sets that time", async () => {
    const changedAt = async () =>
      (await one<{ t: Date | null }>(dana, "select source_changed_at as t from public.review_cells where row_id = $1 and column_id = $2", [rowB, question])).t;
    const unlinked = await changedAt();
    expect(unlinked).not.toBeNull();
    const fresh = await pageId(fileB, 1);
    await link(sam, rowB, fresh, 0, 8);
    const linked = await changedAt();
    expect(new Date(linked!).getTime()).toBeGreaterThan(new Date(unlinked!).getTime());
    // An answer alone, or a member's own value, leaves it.
    await run(sam, "update public.review_cells set answer = 'Bluefin', source_changed_at = '2000-01-01' where row_id = $1 and column_id = $2", [rowB, question]);
    expect(new Date((await changedAt())!).getTime()).toBe(new Date(linked!).getTime());
    await link(sam, rowB, null, null, null);
    expect(new Date((await changedAt())!).getTime()).toBeGreaterThan(new Date(linked!).getTime());
    await run(sam, "update public.review_cells set source_changed_at = '2000-01-01' where row_id = $1 and column_id = $2", [rowB, question]);
    expect(new Date((await changedAt())!).getFullYear()).toBeGreaterThan(2000);
  });

  it("is out of Priya's reach behind the wall", async () => {
    const r = await run(priya, "update public.review_cells set source_page_id = $2, source_start = 0, source_end = 4 where row_id = $1", [rowA, pageA1]);
    expect(r.affectedRows ?? 0).toBe(0);
  });
});

describe("review decisions", () => {
  it("are added by anyone on the matter and never changed or deleted", async () => {
    await decide(dana, rowA, question, "reviewed");
    await decide(sam, rowA, question, "needs_review", "  Check the schedule too ");
    const r = await run<{ decision: string; decided_by: string; reason: string | null }>(
      dana,
      "select decision, decided_by::text as decided_by, reason from public.review_decisions where row_id = $1 and column_id = $2 order by decided_at",
      [rowA, question],
    );
    expect(r.rows).toEqual([
      { decision: "reviewed", decided_by: dana, reason: null },
      { decision: "needs_review", decided_by: sam, reason: "Check the schedule too" },
    ]);
    expect(await codeOf(asUser(pg, dana, (tx) => tx.query("update public.review_decisions set decision = 'reviewed' where row_id = $1", [rowA])))).toBe("42501");
    expect(await codeOf(asUser(pg, dana, (tx) => tx.query("delete from public.review_decisions where row_id = $1", [rowA])))).toBe("42501");
  });

  it("exclude a row only with a reason, and bring it back", async () => {
    expect(await codeOf(decide(dana, rowB, null, "excluded"))).toBe("23514");
    expect(await codeOf(decide(dana, rowB, null, "excluded", "   "))).toBe("23514");
    expect(await codeOf(decide(dana, rowB, question, "excluded", "dup"))).toBe("23514");
    expect(await codeOf(decide(dana, rowB, null, "reviewed"))).toBe("23514");
    // Before it is excluded, its cell takes a decision (the control for the refusals below).
    expect(await decide(sam, rowB, question, "reviewed")).toBeTruthy();
    expect(await decide(dana, rowB, null, "excluded", "A duplicate of the purchase agreement")).toBeTruthy();
    // Excluded: no answer, no source, no cell decision, by the database and not only the screen.
    expect(await codeOf(run(sam, "update public.review_cells set answer = 'x' where row_id = $1 and column_id = $2", [rowB, question]))).toBe("23514");
    expect(await codeOf(link(sam, rowB, await pageId(fileB, 1), 0, 8))).toBe("23514");
    expect(await codeOf(decide(sam, rowB, question, "reviewed"))).toBe("23514");
    expect(await codeOf(decide(sam, rowB, null, "needs_review", "look"))).toBe("23514");
    expect(await decide(sam, rowB, null, "restored")).toBeTruthy();
    expect(await codeOf(run(sam, "update public.review_cells set answer = 'Bluefin Corp' where row_id = $1 and column_id = $2", [rowB, question]))).toBe("ok");
    expect(await codeOf(decide(sam, rowB, question, "reviewed"))).toBe("ok");
  });

  it("need an answer: a cell nobody answered takes no decision", async () => {
    const q = await one<{ id: string }>(dana, "insert into public.review_columns (table_id, question, answer_type) values ($1, 'Unanswered?', 'text') returning id::text as id", [
      tableId,
    ]);
    expect(await codeOf(decide(dana, rowA, q.id, "reviewed"))).toBe("23503");
    expect(await codeOf(decide(dana, rowA, question, "reviewed"))).toBe("ok");
  });

  it("refuse a question from another table", async () => {
    const other = await one<{ id: string }>(dana, "insert into public.review_tables (matter_id, workspace_id, name) values ($1, $2, 'Other') returning id::text as id", [
      ridgeway,
      firmId,
    ]);
    const q = await one<{ id: string }>(dana, "insert into public.review_columns (table_id, question, answer_type) values ($1, 'Q', 'text') returning id::text as id", [
      other.id,
    ]);
    expect(await codeOf(decide(dana, rowA, q.id, "reviewed"))).toBe("23503");
  });

  it("don't exist for Priya, and her decisions fail as on a missing row", async () => {
    const r = await asUser(pg, priya, (tx) => tx.query("select 1 from public.review_decisions where matter_id = $1", [ridgeway]));
    expect(r.rows).toHaveLength(0);
    expect(await codeOf(decide(priya, rowA, question, "reviewed"))).toBe("23503");
    expect(await codeOf(decide(priya, MISSING, question, "reviewed"))).toBe("23503");
  });

  it("go when their table goes", async () => {
    await pg.query("delete from public.review_tables where id = $1", [tableId]);
    const r = await pg.query("select 1 from public.review_decisions where table_id = $1", [tableId]);
    expect(r.rows).toHaveLength(0);
  });
});

describe("a removed record", () => {
  it("can still be read on its row, so its cells' sources read as stale", async () => {
    expect(await removeRecord(db, { userId: dana, firmId }, fileA)).toBe("ok");
    const r = await pg.query<{ removed_at: Date | null }>("select removed_at from public.evidence_files where id = $1", [fileA]);
    expect(r.rows[0]!.removed_at).not.toBeNull();
  });

  it("takes no new source link: its pages are not there to point at", async () => {
    const fileC = await file("Side letter.pdf", "c", ["A side letter between the parties."]);
    const pageC = await pageId(fileC, 1);
    const t = await one<{ id: string }>(dana, "insert into public.review_tables (matter_id, workspace_id, name) values ($1, $2, 'Removed') returning id::text as id", [ridgeway, firmId]);
    const q = await one<{ id: string }>(dana, "insert into public.review_columns (table_id, question, answer_type) values ($1, 'Q', 'text') returning id::text as id", [t.id]);
    const r = await one<{ id: string }>(
      dana,
      "insert into public.review_rows (table_id, file_id, workspace_id, matter_id, file_sha256) values ($1, $2, $3, $4, $5) returning id::text as id",
      [t.id, fileC, firmId, ridgeway, "0".repeat(64)],
    );
    await run(dana, "insert into public.review_cells (row_id, column_id, table_id, workspace_id, matter_id, answer) values ($1, $2, $3, $4, $5, 'A')", [r.id, q.id, t.id, firmId, ridgeway]);
    const linkC = (start: number | null, end: number | null) =>
      run(dana, "update public.review_cells set source_page_id = $3, source_start = $4, source_end = $5 where row_id = $1 and column_id = $2 returning id", [
        r.id,
        q.id,
        start === null ? null : pageC,
        start,
        end,
      ]);
    // The control: while the record is there, the link is taken.
    expect((await linkC(2, 13)).rows).toHaveLength(1);
    expect(await removeRecord(db, { userId: dana, firmId }, fileC)).toBe("ok");
    expect(await codeOf(linkC(0, 6))).toBe("23503");
    // Unlinking still works.
    expect((await linkC(null, null)).rows).toHaveLength(1);
  });
});
