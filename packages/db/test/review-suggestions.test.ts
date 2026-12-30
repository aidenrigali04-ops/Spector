import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { correctRecordPageText, fileRecord, SEED, writeRecordPages, type SpectorDb } from "../src";
import { asAnon, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Suggested answers in a review table: a suggestion is claimed before it's read, rests on a passage the database copied,
 * and is nobody's answer until a person accepts it. Priya is walled off from Ridgeway.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const ridgeway = SEED.matters.ridgewayAcquisition;
const TEXT = "This Agreement is governed by the laws of Delaware. The purchase price is $4,200,000.";
const LAW = { answer: "Delaware", quote: "Delaware", start: TEXT.indexOf("Delaware"), end: TEXT.indexOf("Delaware") + 8 };

let pg: TestPg;
let db: SpectorDb;
let tableId: string;
let rowId: string;
let fileId: string;
let page: string;
let law: string;
let price: string;
let n = 0;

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
const question = async (text: string, type = "text", replaces: string | null = null) =>
  (await one<{ id: string }>(dana, "insert into public.review_columns (table_id, question, answer_type, replaces) values ($1, $2, $3, $4) returning id::text as id", [tableId, text, type, replaces])).id;
const type = (who: string, col: string, text: string) =>
  run(who, "insert into public.review_cells (row_id, column_id, table_id, workspace_id, matter_id, answer) values ($1, $2, $3, $4, $5, $6)", [rowId, col, tableId, firmId, ridgeway, text]);
const decide = (decision: string, reason: string | null = null) =>
  run(dana, "insert into public.review_decisions (row_id, decision, reason) values ($1, $2, $3)", [rowId, decision, reason]);

const claim = async (who: string, cols: string[], again = false, id: string = randomUUID()) => ({
  id,
  got: (await run<{ c: string }>(who, "select claim_review_questions::text as c from public.claim_review_questions($1, $2, $3, $4)", [rowId, cols, id, again])).rows.map((r) => r.c),
});
type Answer = { column: string; answer?: string; page?: string; revision?: number; start?: number; end?: number; quote?: string; others?: number[] };
const save = async (id: string, answers: Answer[], o: { read?: number[]; poor?: number[]; total?: number } = {}) =>
  (await db.asServer((q) =>
    q.query<{ c: string }>("select save_review_suggestions::text as c from private.save_review_suggestions($1, 'tables-fill-1', $2, $3, $4, $5)", [
      id, o.read ?? [1], o.poor ?? [], o.total ?? 1, JSON.stringify(answers),
    ]))).rows.map((r) => r.c);
const release = (id: string) => db.asServer((q) => q.query("select private.release_review_questions($1)", [id]));
type Suggestion = { id: string; status: string; answer: string | null; quote: string | null; page: number | null; revision: number | null; quality: string | null; read: number[]; claim: string | null; cell: string | null; asker: string; decider: string | null };
const suggestion = async (col: string, who: string = dana) =>
  (await run<Suggestion>(
    who,
    `select id::text as id, status, answer, source_quote as quote, source_page_no as page, source_revision as revision, source_quality as quality, pages_read as read,
       claim::text as claim, cell_id::text as cell, asked_by::text as asker, decided_by::text as decider from public.review_suggestions where row_id = $1 and column_id = $2`,
    [rowId, col],
  )).rows[0];
const accept = async (who: string, id: string, answer: string | null = null) =>
  (await one<{ r: string }>(who, "select public.accept_review_suggestion($1, $2) as r", [id, answer])).r;
const dismiss = async (who: string, id: string, back = false) => (await one<{ r: boolean }>(who, "select public.dismiss_review_suggestion($1, $2) as r", [id, back])).r;
const cell = async (col: string) =>
  (await run<{ id: string; answer: string; by: string; quote: string | null; linked: string | null }>(
    dana, "select id::text as id, answer, answered_by::text as by, source_quote as quote, source_linked_by::text as linked from public.review_cells where row_id = $1 and column_id = $2", [rowId, col])).rows[0];
const correct = async (text: string) => {
  const { r } = (await pg.query<{ r: number }>("select text_revision as r from public.evidence_pages where id = $1", [page])).rows[0]!;
  expect(await correctRecordPageText(db, { userId: dana, firmId }, { pageId: page, revision: r, text, reason: "Misread" })).toBe("saved");
};
/** Asks and answers the law question, as one press does. */
const suggested = async () => {
  const c = await claim(dana, [law]);
  expect(await save(c.id, [{ column: law, ...LAW, page, revision: 1 }])).toEqual([law]);
  return (await suggestion(law))!;
};

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 120_000);

// Each test has its own document, table and questions.
beforeEach(async () => {
  n++;
  const filed = await fileRecord(db, { userId: dana, firmId }, ridgeway, { name: `Purchase agreement ${n}.pdf`, sha256: n.toString(16).padStart(64, "0"), bytes: 1000 });
  if (filed.outcome !== "filed") throw new Error(filed.outcome);
  fileId = filed.id;
  await writeRecordPages(db, fileId, [{ pageNo: 1, text: TEXT, textSource: "layer", quality: "ok" }]);
  page = (await pg.query<{ id: string }>("select id::text as id from public.evidence_pages where file_id = $1", [fileId])).rows[0]!.id;
  tableId = (await one<{ id: string }>(dana, "insert into public.review_tables (matter_id, workspace_id, name) values ($1, $2, $3) returning id::text as id", [ridgeway, firmId, `Diligence ${n}`])).id;
  law = await question("What law governs?");
  price = await question("What is the price?", "number");
  rowId = (await one<{ id: string }>(
    dana, "insert into public.review_rows (table_id, file_id, workspace_id, matter_id, file_sha256) values ($1, $2, $3, $4, $5) returning id::text as id",
    [tableId, fileId, firmId, ridgeway, "0".repeat(64)])).id;
});

describe("asking", () => {
  it("claims the open questions once: a second press at the same time gets none of them", async () => {
    await type(dana, price, "4200000");
    const first = await claim(dana, [law, price]);
    expect(first.got).toEqual([law]);
    expect((await claim(sam, [law, price])).got).toEqual([]);
    expect(await suggestion(law)).toMatchObject({ status: "asked", answer: null, claim: first.id, asker: dana });
  });

  it("gives a claim nobody finished to the next press, and the late one writes nothing", async () => {
    const first = await claim(dana, [law]);
    await pg.query("update public.review_suggestions set claimed_at = now() - interval '11 minutes' where claim = $1", [first.id]);
    const second = await claim(sam, [law]);
    expect(second.got).toEqual([law]);
    expect(await save(first.id, [{ column: law, ...LAW, page, revision: 1 }])).toEqual([]);
    expect(await save(second.id, [{ column: law, ...LAW, page, revision: 1 }])).toEqual([law]);
    expect(await suggestion(law)).toMatchObject({ status: "suggested", asker: sam });
  });

  it("doesn't ask a closed question, one of another table, or anything of a document that's excluded or removed", async () => {
    const reworded = await question("Which state's law governs?", "text", law);
    const mine = tableId;
    tableId = (await one<{ id: string }>(dana, "insert into public.review_tables (matter_id, workspace_id, name) values ($1, $2, 'Other') returning id::text as id", [ridgeway, firmId])).id;
    const elsewhere = await question("Who signs?");
    tableId = mine;
    const c = await claim(dana, [law, reworded, elsewhere]);
    expect(c.got).toEqual([reworded]);
    await release(c.id);
    await decide("excluded", "A draft");
    expect((await claim(dana, [price])).got).toEqual([]);
    await decide("restored");
    await pg.query("update public.evidence_files set removed_at = now(), removed_by = $2 where id = $1", [fileId, dana]);
    expect((await claim(dana, [price])).got).toEqual([]);
  });

  it("asks one cell again only one at a time", async () => {
    expect(await codeOf(claim(dana, [law, price], true))).toBe("23514");
    expect(await codeOf(claim(dana, []))).toBe("23514");
  });
});

describe("what was found", () => {
  it("copies the passage from the page, with its revision, and says who asked and what was read", async () => {
    const c = await claim(sam, [law, price]);
    expect((await save(c.id, [{ column: law, ...LAW, page, revision: 1 }, { column: price }], { read: [1, 2], poor: [2], total: 9 })).sort()).toEqual([law, price].sort());
    expect(await suggestion(law)).toMatchObject({ status: "suggested", answer: "Delaware", quote: "Delaware", page: 1, revision: 1, quality: "ok", read: [1, 2], claim: null, asker: sam });
    expect(await suggestion(price)).toMatchObject({ status: "not_found", answer: null, quote: null, page: null, read: [1, 2] });
    expect((await pg.query("select pages_poor, pages_total, prompt_version from public.review_suggestions where column_id = $1", [price])).rows).toEqual([
      { pages_poor: [2], pages_total: 9, prompt_version: "tables-fill-1" },
    ]);
  });

  it("says which other pages answer it differently", async () => {
    const c = await claim(dana, [law, price]);
    await save(c.id, [{ column: law, ...LAW, page, revision: 1, others: [7, 3, 7, 1] }, { column: price, others: [2] }], { total: 9 });
    expect((await pg.query("select column_id::text as c, other_pages from public.review_suggestions where table_id = $1 order by status desc", [tableId])).rows).toEqual([
      { c: law, other_pages: [1, 3, 7] },
      { c: price, other_pages: [] },
    ]);
  });

  it("is no answer: the table has none, and nothing can be marked reviewed", async () => {
    await suggested();
    expect((await run(dana, "select 1 from public.review_cells where table_id = $1", [tableId])).rows).toHaveLength(0);
    expect(await codeOf(run(dana, "insert into public.review_decisions (row_id, column_id, decision) values ($1, $2, 'reviewed')", [rowId, law]))).toBe("23503");
  });

  it.each<[string, () => Partial<Answer>]>([
    ["a page of another text revision", () => ({ revision: 2 })],
    ["a page of no such document", () => ({ page: randomUUID() })],
    ["a span past the page's end", () => ({ end: TEXT.length + 1 })],
    ["a span of blanks", () => ({ start: TEXT.indexOf(" "), end: TEXT.indexOf(" ") + 1, quote: " " })],
    ["a span that gives other words than the ones read", () => ({ start: LAW.start - 1, end: LAW.end - 1 })],
    ["no span", () => ({ start: undefined, end: undefined })],
  ])("isn't kept for %s, and the question is open again", async (_what, wrong) => {
    const c = await claim(dana, [law]);
    expect(await save(c.id, [{ column: law, ...LAW, page, revision: 1, ...wrong() }])).toEqual([]);
    expect(await suggestion(law)).toBeUndefined();
    expect((await claim(dana, [law])).got).toEqual([law]);
  });

  it("isn't kept for a cell somebody answered meanwhile, or a question or document taken out meanwhile", async () => {
    let c = await claim(dana, [law, price]);
    await type(sam, law, "New York");
    await question("What's the total price?", "number", price);
    expect(await save(c.id, [{ column: law, ...LAW, page, revision: 1 }, { column: price }])).toEqual([]);
    expect(await cell(law)).toMatchObject({ answer: "New York", by: sam });
    const third = await question("Who are the parties?");
    c = await claim(dana, [third]);
    await decide("excluded", "A draft");
    expect(await save(c.id, [{ column: third }])).toEqual([]);
  });

  it("keeps an earlier result when asking again fails", async () => {
    const before = await suggested();
    const c = await claim(dana, [law], true);
    expect(c.got).toEqual([law]);
    await release(c.id);
    expect(await suggestion(law)).toEqual(before);
  });
});

describe("asking the column again", () => {
  it("leaves a current suggestion, and a not found, alone until the document's text changes", async () => {
    const c = await claim(dana, [law, price]);
    await save(c.id, [{ column: law, ...LAW, page, revision: 1 }, { column: price }]);
    expect((await claim(dana, [law, price])).got).toEqual([]);
    await correct(TEXT.replace("4,200,000", "4,300,000"));
    expect((await claim(dana, [law, price])).got.sort()).toEqual([law, price].sort());
  });

  it("leaves a dismissed one alone, whatever changed; asking for that one cell doesn't", async () => {
    const s = await suggested();
    expect(await dismiss(sam, s.id)).toBe(true);
    expect(await suggestion(law)).toMatchObject({ status: "dismissed", decider: sam });
    await correct(`${TEXT} Signed.`);
    expect((await claim(dana, [law])).got).toEqual([]);
    expect((await claim(dana, [law], true)).got).toEqual([law]);
  });

  it("leaves an accepted answer that was cleared alone too", async () => {
    await accept(dana, (await suggested()).id);
    await run(dana, "delete from public.review_cells where row_id = $1 and column_id = $2", [rowId, law]);
    expect(await suggestion(law)).toMatchObject({ status: "accepted", cell: null });
    expect((await claim(dana, [law])).got).toEqual([]);
    expect((await claim(dana, [law], true)).got).toEqual([law]);
  });
});

describe("accepting", () => {
  it("writes the person's own answer with its source, not reviewed, and keeps where it came from", async () => {
    const s = await suggested();
    expect(await accept(sam, s.id)).toBe("accepted");
    const c = (await cell(law))!;
    expect(c).toMatchObject({ answer: "Delaware", by: sam, quote: "Delaware", linked: sam });
    expect((await run(dana, "select 1 from public.review_decisions where row_id = $1", [rowId])).rows).toHaveLength(0);
    expect(await suggestion(law)).toMatchObject({ status: "accepted", answer: "Delaware", cell: c.id, decider: sam });
    // Once.
    expect(await accept(dana, s.id)).toBe("answered");
  });

  it("takes the answer as the person changed it, and the suggestion keeps its own words", async () => {
    await accept(dana, (await suggested()).id, "The State of Delaware");
    expect(await cell(law)).toMatchObject({ answer: "The State of Delaware", by: dana, quote: "Delaware" });
    expect(await suggestion(law)).toMatchObject({ answer: "Delaware" });
  });

  it("never replaces what somebody typed meanwhile", async () => {
    const s = await suggested();
    await type(sam, law, "New York");
    expect(await accept(dana, s.id)).toBe("answered");
    expect(await cell(law)).toMatchObject({ answer: "New York", by: sam, quote: null });
    expect(await suggestion(law)).toMatchObject({ status: "suggested", cell: null });
  });

  it("goes by the page as it is now: a passage that moved is linked where it is, and one that's gone refuses", async () => {
    let s = await suggested();
    await correct(`Exhibit A. ${TEXT}`);
    expect(await accept(dana, s.id)).toBe("accepted");
    const { start } = await one<{ start: number }>(dana, "select source_start as start from public.review_cells where row_id = $1 and column_id = $2", [rowId, law]);
    expect(start).toBe(LAW.start + "Exhibit A. ".length);

    const c = await claim(dana, [price]);
    const at = TEXT.indexOf("4,200,000") + "Exhibit A. ".length;
    await save(c.id, [{ column: price, answer: "4200000", page, revision: 2, start: at, end: at + 9, quote: "4,200,000" }]);
    s = (await suggestion(price))!;
    await correct("The page was read again, and no longer says it.");
    expect(await accept(dana, s.id)).toBe("stale");
    expect(await cell(price)).toBeUndefined();
    // Moved behind a character the browser counts as two: linked where the browser finds it.
    const now = `\u{1D538} ${TEXT}`;
    await correct(now);
    expect(await accept(dana, s.id)).toBe("accepted");
    expect(await one(dana, "select source_start as start, source_end as end, source_quote as quote from public.review_cells where row_id = $1 and column_id = $2", [rowId, price])).toEqual({
      start: now.indexOf("4,200,000"),
      end: now.indexOf("4,200,000") + 9,
      quote: "4,200,000",
    });
  });

  it("is kept and accepted on a page with emoji, before the passage and in it", async () => {
    const texts = `Sam \u{1F44D}\u{1F3FD}: ${TEXT} Dana: agreed \u{1F91D} at $4,200,000 \u{1F389} then.`;
    await correct(texts);
    for (const [column, answer, quote] of [
      [law, "Delaware", "the laws of Delaware"],
      [price, "4200000", "agreed \u{1F91D} at $4,200,000 \u{1F389}"],
    ] as const) {
      const start = texts.indexOf(quote);
      const c = await claim(dana, [column]);
      expect(await save(c.id, [{ column, answer, page, revision: 2, start, end: start + quote.length, quote }])).toEqual([column]);
      const s = (await suggestion(column))!;
      expect(s).toMatchObject({ status: "suggested", quote });
      expect(await accept(dana, s.id)).toBe("accepted");
      expect(await one(dana, "select source_start as start, source_end as end, source_quote as quote from public.review_cells where row_id = $1 and column_id = $2", [rowId, column])).toEqual({
        start,
        end: start + quote.length,
        quote,
      });
    }
  });

  it("refuses the one on screen once it was asked again, dismissed, or its record was removed", async () => {
    const s = await suggested();
    const c = await claim(sam, [law], true);
    await save(c.id, [{ column: law, ...LAW, answer: "Delaware law", page, revision: 1 }]);
    expect(await accept(dana, s.id)).toBe("gone");
    const now = (await suggestion(law))!;
    await dismiss(dana, now.id);
    expect(await accept(dana, now.id)).toBe("gone");
    expect(await dismiss(dana, now.id, true)).toBe(true);
    expect(await suggestion(law)).toMatchObject({ status: "suggested", decider: null });
    await pg.query("update public.evidence_files set removed_at = now(), removed_by = $2 where id = $1", [fileId, dana]);
    expect(await accept(dana, now.id)).toBe("stale");
  });

  it("goes through the cell's own checks", async () => {
    const c = await claim(dana, [price]);
    const at = TEXT.indexOf("4,200,000");
    await save(c.id, [{ column: price, answer: "4200000", page, revision: 1, start: at, end: at + 9, quote: "4,200,000" }]);
    const s = (await suggestion(price))!;
    expect(await codeOf(accept(dana, s.id, "about four million"))).toBe("23514");
    await decide("excluded", "A draft");
    expect(await codeOf(accept(dana, s.id))).toBe("23514");
    await decide("restored");
    await question("What's the total price?", "number", price);
    expect(await codeOf(accept(dana, s.id))).toBe("23514");
    expect(await suggestion(price)).toMatchObject({ status: "suggested" });
  });
});

describe("the wall", () => {
  it("shows Priya none, and answers her as it does for one that isn't there", async () => {
    const s = await suggested();
    expect((await run(priya, "select 1 from public.review_suggestions where matter_id = $1", [ridgeway])).rows).toHaveLength(0);
    expect(await accept(priya, s.id)).toBe("gone");
    expect(await dismiss(priya, s.id)).toBe(false);
    const walled = await claim(priya, [price]).then(() => "ok", (e: Error) => e.message);
    const real = rowId;
    rowId = randomUUID();
    expect(await claim(priya, [price]).then(() => "ok", (e: Error) => e.message)).toBe(walled);
    rowId = real;
    expect(walled).toMatch(/review row not found/);
  });

  it("lets somebody who may only view the matter read them, and nothing more", async () => {
    const s = await suggested();
    // A share opens a team's matter, never a walled one.
    const { access } = (await pg.query<{ access: string }>("select access from public.matters where id = $1", [ridgeway])).rows[0]!;
    await pg.query("update public.matters set access = 'team' where id = $1", [ridgeway]);
    const g = (await pg.query<{ id: string }>(
      "insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by) values ($1, $2, $3, 'viewer', $4) returning id::text as id", [firmId, priya, ridgeway, dana])).rows[0]!.id;
    expect(await suggestion(law, priya)).toMatchObject({ status: "suggested" });
    for (const p of [claim(priya, [price]), claim(priya, [law], true), accept(priya, s.id), dismiss(priya, s.id)]) expect(await codeOf(p)).toBe("42501");
    await pg.query("delete from public.access_grants where id = $1", [g]);
    await pg.query("update public.matters set access = $2 where id = $1", [ridgeway, access]);
  });

  it("lets no member write one, or say what was found, and nobody signed out do anything", async () => {
    const s = await suggested();
    expect(await codeOf(run(dana, "update public.review_suggestions set answer = 'x' where id = $1", [s.id]))).toBe("42501");
    expect(await codeOf(run(dana, "delete from public.review_suggestions where id = $1", [s.id]))).toBe("42501");
    expect(await codeOf(run(dana, "insert into public.review_suggestions (table_id, row_id, column_id, workspace_id, matter_id, file_id) values ($1, $2, $3, $4, $5, $6)", [tableId, rowId, price, firmId, ridgeway, fileId]))).toBe("42501");
    const c = await claim(dana, [price]);
    expect(await codeOf(run(dana, "select private.save_review_suggestions($1, 'p', '{1}', '{}', 1, '[]')", [c.id]))).toBe("42501");
    expect(await codeOf(run(dana, "select private.release_review_questions($1)", [c.id]))).toBe("42501");
    expect(await codeOf(asAnon(pg, (tx) => tx.query("select * from public.review_suggestions")))).toBe("42501");
    for (const sql of [
      `select public.claim_review_questions('${rowId}', array['${price}']::uuid[], '${randomUUID()}')`,
      `select public.accept_review_suggestion('${s.id}')`,
      `select public.dismiss_review_suggestion('${s.id}')`,
    ]) await expect(asAnon(pg, (tx) => tx.query(sql))).rejects.toThrow(/Sign in first/);
  });
});

it("goes with its table", async () => {
  await suggested();
  await pg.query("delete from public.review_tables where id = $1", [tableId]);
  expect((await pg.query("select 1 from public.review_suggestions where table_id = $1", [tableId])).rows).toHaveLength(0);
});
