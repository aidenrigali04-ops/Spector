import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { correctRecordPageText, fileRecord, keepPrintedPage, memberOf, openLocalDb, SEED, seedLocalFirm, writeRecordPages, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Review tables on the server (phase 5, slice 1): make a table on a matter, add questions and records, answer
 * four cells, and read them back as a reload would. Against a local Postgres with the real migrations and the
 * seeded firm (Marrow & Lisle): Dana and Sam are lawyers on the walled Ridgeway acquisition; Priya, a paralegal,
 * is outside the wall.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return {
    ...actual,
    currentMember: async () => member,
    requireMember: async () => {
      if (!member) throw new Error("redirect:/sign-in");
      return member;
    },
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const actions = await import("@/app/(paper)/(app)/review-tables/actions");
const { getReviewTableOn, listReviewTablesOn, mattersForTablesOn } = await import("./queries");
const { asViewer } = await import("@/server/sql");

const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const ridgeway = SEED.matters.ridgewayAcquisition;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const files: string[] = [];
const PAGE = "This Agreement is made between Ridgeway Holdings LLC and Bluefin Corp.";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-review-tables-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = {
    dana: (await memberOf(db, dana, firmId))!,
    sam: (await memberOf(db, sam, firmId))!,
    priya: (await memberOf(db, priya, firmId))!,
  };
  for (const [name, c] of [
    ["Purchase agreement.pdf", "a"],
    ["Disclosure schedule.pdf", "b"],
  ] as const) {
    const r = await fileRecord(db, { userId: dana, firmId }, ridgeway, { name, sha256: c.repeat(64), bytes: 1000 });
    if (r.outcome !== "filed") throw new Error(r.outcome);
    await writeRecordPages(db, r.id, [{ pageNo: 1, text: `${name}: ${PAGE}`, textSource: "layer", quality: "ok" }]);
    files.push(r.id);
  }
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

const read = (id: string) => asViewer((q, v) => getReviewTableOn(q, v.firm.id, id));

describe("a review table filled in by hand", () => {
  let tableId: string;
  let questions: string[];

  it("is made on a matter, with questions and the matter's records as rows", async () => {
    as("dana");
    const made = await actions.createReviewTable({ matterId: ridgeway, name: "Diligence review" });
    if (!made.ok) throw new Error(made.message);
    tableId = made.id;

    const asked = [
      await actions.addReviewQuestion(tableId, { question: "Who are the parties?", answerType: "text", choices: null }),
      await actions.addReviewQuestion(tableId, { question: "Change of control?", answerType: "yes_no", choices: null }),
      await actions.addReviewQuestion(tableId, { question: "Governing law", answerType: "choice", choices: ["Delaware", "New York"] }),
    ];
    questions = asked.map((a) => (a.ok ? a.id : ""));
    expect(asked.every((a) => a.ok)).toBe(true);

    const addable = await actions.listAddableRecords(tableId);
    expect(addable.ok && addable.records.map((r) => r.name).sort()).toEqual(["Disclosure schedule.pdf", "Purchase agreement.pdf"]);
    expect(await actions.addReviewDocuments(tableId, [files[0]!, files[1]!, files[0]!])).toEqual({ ok: true, added: 2 });
    const again = await actions.listAddableRecords(tableId);
    expect(again.ok && again.records).toEqual([]);
  });

  it("keeps four answers by hand, and they read back with who answered", async () => {
    as("dana");
    const t = (await read(tableId))!;
    const [rowA, rowB] = t.documents.map((d) => d.id);
    const saves = [
      await actions.saveReviewCell(rowA!, questions[0]!, "Ridgeway Holdings LLC and Bluefin Corp"),
      await actions.saveReviewCell(rowA!, questions[1]!, "Yes"),
      await actions.saveReviewCell(rowB!, questions[1]!, "no"),
      await actions.saveReviewCell(rowB!, questions[2]!, "Delaware"),
    ];
    expect(saves.map((s) => s.ok && s.cell?.answer)).toEqual(["Ridgeway Holdings LLC and Bluefin Corp", "yes", "no", "Delaware"]);
    expect(saves.every((s) => s.ok && s.cell?.answeredByName === "Dana Okafor")).toBe(true);

    as("sam");
    const reloaded = (await read(tableId))!;
    expect(reloaded.name).toBe("Diligence review");
    expect(reloaded.questions.map((q) => q.question)).toEqual(["Who are the parties?", "Change of control?", "Governing law"]);
    expect(reloaded.documents.map((d) => d.name)).toEqual(["Purchase agreement.pdf", "Disclosure schedule.pdf"]);
    expect(reloaded.cells).toHaveLength(4);
    const list = await asViewer((q, v) => listReviewTablesOn(q, v.firm.id));
    expect(list.find((x) => x.id === tableId)).toMatchObject({ documents: 2, questions: 3, answered: 4, createdByName: "Dana Okafor" });
  });

  it("refuses an answer that doesn't fit, and clears a cell with an empty one", async () => {
    as("sam");
    const t = (await read(tableId))!;
    const rowA = t.documents[0]!.id;
    const bad = await actions.saveReviewCell(rowA, questions[2]!, "Texas");
    expect(bad).toEqual({ ok: false, message: "the answer is one of the question's choices" });
    expect(await actions.saveReviewCell(rowA, questions[1]!, "  ")).toEqual({ ok: true, cell: null });
    expect((await read(tableId))!.cells).toHaveLength(3);
  });

  it("doesn't exist for Priya, outside the wall", async () => {
    as("priya");
    expect(await read(tableId)).toBeNull();
    const list = await asViewer((q, v) => listReviewTablesOn(q, v.firm.id));
    expect(list.find((x) => x.id === tableId)).toBeUndefined();
    const matters = await asViewer((q, v) => mattersForTablesOn(q, v.firm.id));
    expect(matters.map((m) => m.id)).not.toContain(ridgeway);
    expect(await actions.createReviewTable({ matterId: ridgeway, name: "Peek" })).toMatchObject({ ok: false });
    expect(await actions.addReviewQuestion(tableId, { question: "Q", answerType: "text", choices: null })).toMatchObject({ ok: false });
    expect(await actions.listAddableRecords(tableId)).toEqual({ ok: true, records: [] });
    const rowA = (await (as("dana"), read(tableId)))!.documents[0]!.id;
    as("priya");
    expect(await actions.saveReviewCell(rowA, questions[0]!, "x")).toMatchObject({ ok: false });
    expect(await actions.renameReviewTable(tableId, "Mine")).toMatchObject({ ok: false });
  });
});

describe("sources and review (slice 2)", () => {
  let tableId: string;
  let question: string;
  let rowId: string;

  beforeAll(async () => {
    member = people.dana;
    const made = await actions.createReviewTable({ matterId: ridgeway, name: "Sources" });
    if (!made.ok) throw new Error(made.message);
    tableId = made.id;
    const q = await actions.addReviewQuestion(tableId, { question: "Who are the parties?", answerType: "text", choices: null });
    if (!q.ok) throw new Error(q.message);
    question = q.id;
    await actions.addReviewDocuments(tableId, [files[0]!]);
    rowId = (await read(tableId))!.documents[0]!.id;
    await actions.saveReviewCell(rowId, question, "Ridgeway Holdings LLC and Bluefin Corp");
    member = null;
  });

  const seen = async () => (await (as("dana"), read(tableId)))!.cells[0]!.seen;

  it("links a cell to a passage on its record's page, and the link opens there", async () => {
    as("sam");
    const pages = await actions.listSourcePages(rowId);
    if (!pages.ok) throw new Error(pages.message);
    expect(pages.pages.map((p) => p.pageNo)).toEqual([1]);
    const text = pages.pages[0]!.text;
    const start = text.indexOf("Ridgeway");
    const end = text.indexOf(" Corp.") + " Corp".length;
    const linked = await actions.linkReviewSource(rowId, question, { pageId: pages.pages[0]!.id, start, end, quote: text.slice(start, end) });
    // Words that aren't at those offsets are never linked: the browser and the database count some characters differently.
    expect(await actions.linkReviewSource(rowId, question, { pageId: pages.pages[0]!.id, start: start + 1, end, quote: text.slice(start, end) })).toMatchObject({
      ok: false,
      message: expect.stringMatching(/couldn't be matched/),
    });
    expect(linked.ok && linked.cell.source).toMatchObject({
      pageNo: 1,
      start,
      end,
      quote: "Ridgeway Holdings LLC and Bluefin Corp",
      linkedByName: "Sam Reyes",
      stale: false,
    });
    // Linking isn't answering.
    expect(linked.ok && linked.cell.answeredByName).toBe("Dana Okafor");
    // The refused one, after this link, left it as it was.
    expect((await read(tableId))!.cells[0]!.source).toMatchObject({ start, end, stale: false });
  });

  it("links a passage on a page with emoji, before the passage, in it and after it", async () => {
    as("dana");
    const text = "Sam: \u{1F6A2} is in. Dana: \u{1F44D} ship it \u{1F6A2} on May 2. Sam: done \u{1F389}";
    const r = await fileRecord(db, { userId: dana, firmId }, ridgeway, { name: "Texts.pdf", sha256: "e".repeat(64), bytes: 1000 });
    if (r.outcome !== "filed") throw new Error(r.outcome);
    await writeRecordPages(db, r.id, [{ pageNo: 1, text, textSource: "layer", quality: "ok" }]);
    const made = await actions.createReviewTable({ matterId: ridgeway, name: "Text messages" });
    if (!made.ok) throw new Error(made.message);
    const asked = await actions.addReviewQuestion(made.id, { question: "What was agreed?", answerType: "text", choices: null });
    if (!asked.ok) throw new Error(asked.message);
    await actions.addReviewDocuments(made.id, [r.id]);
    const row = (await read(made.id))!.documents[0]!.id;
    await actions.saveReviewCell(row, asked.id, "Ship on May 2");
    const pages = await actions.listSourcePages(row);
    if (!pages.ok) throw new Error(pages.message);
    const page = pages.pages[0]!;
    expect(page.text).toBe(text);
    for (const quote of ["Sam:", "on May 2.", "ship it \u{1F6A2} on May 2", "\u{1F389}"]) {
      const start = text.indexOf(quote);
      const end = start + quote.length;
      expect(await actions.linkReviewSource(row, asked.id, { pageId: page.id, start, end, quote })).toMatchObject({ ok: true, cell: { source: { start, end, quote, stale: false } } });
      expect((await read(made.id))!.cells[0]!.source).toMatchObject({ start, end, quote, stale: false });
      // One along, unless that's past the end of the page.
      if (end === text.length) continue;
      expect(await actions.linkReviewSource(row, asked.id, { pageId: page.id, start: start + 1, end: end + 1, quote })).toMatchObject({ ok: false, message: expect.stringMatching(/couldn't be matched/) });
      expect((await read(made.id))!.cells[0]!.source).toMatchObject({ start, end, quote });
    }
    // It's out of date once its words are no longer at its place, and not for a correction after them.
    const correct = (revision: number, now: string) => correctRecordPageText(db, { userId: dana, firmId }, { pageId: page.id, revision, text: now, reason: "The scan misread it" });
    expect(await correct(1, `${text} Dana: thanks`)).toBe("saved");
    expect((await read(made.id))!.cells[0]!.source).toMatchObject({ stale: false });
    expect(await correct(2, `Friday. ${text}`)).toBe("saved");
    expect((await read(made.id))!.cells[0]!.source).toMatchObject({ stale: true });
  });

  it("gives the number printed on the page once it's known, and the source isn't changed by it", async () => {
    as("sam");
    const pages = await actions.listSourcePages(rowId);
    if (!pages.ok) throw new Error(pages.message);
    const source = async () => (await read(tableId))!.cells[0]!.source;
    expect(await source()).toMatchObject({ pageNo: 1, printedPage: null, stale: false });
    expect(await keepPrintedPage(db, pages.pages[0]!.id, "SMITH 000123")).toBe(true);
    expect(await source()).toMatchObject({ pageNo: 1, printedPage: "SMITH 000123", stale: false, revision: 1 });
  });

  it("marks the source stale once the page reads differently", async () => {
    await db.asServer(async (q) => {
      await q.query("delete from public.evidence_pages where file_id = $1", [files[0]]);
    });
    await writeRecordPages(db, files[0]!, [{ pageNo: 1, text: "A page read again, with other words on it entirely.", textSource: "ocr", quality: "ok" }]);
    as("dana");
    const cell = (await read(tableId))!.cells[0]!;
    expect(cell.source).toMatchObject({ pageNo: 1, quote: "Ridgeway Holdings LLC and Bluefin Corp", stale: true });
  });

  it("keeps review decisions, and an answer changed after one reads as changed since review", async () => {
    as("dana");
    const reviewed = await actions.decideReviewCell(rowId, question, "reviewed", await seen());
    expect(reviewed.ok && reviewed.cell.review).toMatchObject({ decision: "reviewed", byName: "Dana Okafor", outdated: false });
    const flagged = await actions.decideReviewCell(rowId, question, "needs_review", await seen(), " Check the schedule ");
    expect(flagged.ok && flagged.cell.review).toMatchObject({ decision: "needs_review", reason: "Check the schedule", outdated: false });
    const changed = await actions.saveReviewCell(rowId, question, "Ridgeway Holdings LLC");
    expect(changed.ok && changed.cell?.review).toMatchObject({ decision: "needs_review", outdated: true });
    expect(changed.ok && changed.cell?.source?.quote).toBe("Ridgeway Holdings LLC and Bluefin Corp");
  });

  it("refuses a decision on a cell that changed after the reviewer's screen loaded", async () => {
    as("dana");
    const old = await seen();
    await actions.saveReviewCell(rowId, question, "Ridgeway Holdings LLC and Bluefin Corp.");
    expect(await actions.decideReviewCell(rowId, question, "reviewed", old)).toMatchObject({ ok: false, message: expect.stringMatching(/changed after you opened it/) });
    const now = await actions.decideReviewCell(rowId, question, "reviewed", await seen());
    expect(now.ok && now.cell.review).toMatchObject({ decision: "reviewed", outdated: false });
  });

  it("reads a reviewed cell as changed once its source is relinked or unlinked", async () => {
    as("sam");
    const pages = await actions.listSourcePages(rowId);
    if (!pages.ok) throw new Error(pages.message);
    const page = pages.pages[0]!;
    const relinked = await actions.linkReviewSource(rowId, question, { pageId: page.id, start: 0, end: 6, quote: page.text.slice(0, 6) });
    expect(relinked.ok && relinked.cell).toMatchObject({ source: { quote: "A page", stale: false }, review: { decision: "reviewed", outdated: true } });
    as("dana");
    const again = await actions.decideReviewCell(rowId, question, "reviewed", await seen());
    expect(again.ok && again.cell.review).toMatchObject({ outdated: false });
    const unlinked = await actions.linkReviewSource(rowId, question, null);
    expect(unlinked.ok && unlinked.cell).toMatchObject({ source: null, review: { decision: "reviewed", outdated: true } });
    // Linking the same span after the page's text is corrected in place copies the passage as it reads now.
    await actions.linkReviewSource(rowId, question, { pageId: page.id, start: 0, end: 6, quote: "A page" });
    await correctRecordPageText(db, { userId: SEED.people.dana, firmId: SEED.firmId }, { pageId: page.id, revision: 1, text: "B page read again.", reason: "The scan misread the first letter" });
    expect((await read(tableId))!.cells[0]!.source).toMatchObject({ quote: "A page", stale: true });
    const fresh = await actions.linkReviewSource(rowId, question, { pageId: page.id, start: 0, end: 6, quote: "B page" });
    expect(fresh.ok && fresh.cell.source).toMatchObject({ quote: "B page", stale: false });
  });

  it("excludes a row with a reason, and brings it back", async () => {
    as("dana");
    expect(await actions.excludeReviewRow(rowId, "  ")).toMatchObject({ ok: false });
    expect(await actions.excludeReviewRow(rowId, "A duplicate of the signed copy")).toEqual({ ok: true });
    expect((await read(tableId))!.documents[0]!.excluded).toMatchObject({ reason: "A duplicate of the signed copy", byName: "Dana Okafor" });
    // An excluded document takes no answer, source or decision until it is brought back.
    const refused = { ok: false, message: expect.stringMatching(/excluded from review/) };
    expect(await actions.saveReviewCell(rowId, question, "Someone else")).toMatchObject(refused);
    expect(await actions.decideReviewCell(rowId, question, "reviewed", await seen())).toMatchObject(refused);
    expect(await actions.linkReviewSource(rowId, question, null)).toMatchObject(refused);
    as("sam");
    expect(await actions.excludeReviewRow(rowId, null)).toEqual({ ok: true });
    expect((await read(tableId))!.documents[0]!.excluded).toBeNull();
  });

  it("does nothing for Priya, outside the wall", async () => {
    as("priya");
    expect(await actions.listSourcePages(rowId)).toEqual({ ok: true, pages: [] });
    expect(await actions.decideReviewCell(rowId, question, "reviewed", "0")).toMatchObject({ ok: false });
    expect(await actions.excludeReviewRow(rowId, "mine")).toMatchObject({ ok: false });
    expect(await actions.linkReviewSource(rowId, question, null)).toMatchObject({ ok: false });
  });
});

describe("versions and export (slice 3)", () => {
  let exportTable: (id: string, format: string) => Promise<Response>;
  let tableId: string;
  let v1: string;
  let v2: string;
  let other: string;
  let rowA: string;
  let rowB: string;
  const lease = SEED.matters.leaseRenewal;

  beforeAll(async () => {
    const route = await import("@/app/api/review-tables/[id]/export/route");
    exportTable = (id, format) =>
      route.GET(new Request(`https://spector.test/api/review-tables/${id}/export?format=${format}`), { params: Promise.resolve({ id }) });
    member = people.dana;
    const made = await actions.createReviewTable({ matterId: ridgeway, name: "Versions: law" });
    if (!made.ok) throw new Error(made.message);
    tableId = made.id;
    const q = await actions.addReviewQuestion(tableId, { question: "What law governs?", answerType: "text", choices: null });
    const q2 = await actions.addReviewQuestion(tableId, { question: "Purchase price", answerType: "number", choices: null });
    if (!q.ok || !q2.ok) throw new Error("question");
    v1 = q.id;
    other = q2.id;
    await actions.addReviewDocuments(tableId, [files[0]!, files[1]!]);
    [rowA, rowB] = (await read(tableId))!.documents.map((d) => d.id) as [string, string];
    await actions.saveReviewCell(rowA, v1, "Delaware");
    await actions.saveReviewCell(rowA, other, "-1200.5");
    await actions.saveReviewCell(rowB, v1, "=HYPERLINK(\"https://example.test\")");
    const seen = (await read(tableId))!.cells.find((c) => c.rowId === rowA && c.columnId === v1)!.seen;
    await actions.decideReviewCell(rowA, v1, "reviewed", seen);
    member = null;
  });

  it("changes a question by a new version that takes its place with no answers", async () => {
    as("sam");
    const edited = await actions.editReviewQuestion(v1, { question: " Which state's law governs? ", answerType: "choice", choices: ["Delaware", "New York"] });
    if (!edited.ok) throw new Error(edited.message);
    v2 = edited.id;
    const t = (await read(tableId))!;
    expect(t.questions.map((q) => [q.id, q.question, q.version, q.writtenByName])).toEqual([
      [v2, "Which state's law governs?", 2, "Sam Reyes"],
      [other, "Purchase price", 1, "Dana Okafor"],
    ]);
    expect(t.questions[0]!.history).toMatchObject([{ id: v1, version: 1, question: "What law governs?", answerType: "text", writtenByName: "Dana Okafor", answers: 2 }]);
    // The earlier answers stay readable, with who gave them and how they were reviewed.
    const kept = await actions.listKeptAnswers(v2);
    expect(kept.ok && kept.kept).toMatchObject([
      { rowId: rowA, versionId: v1, document: "Purchase agreement.pdf", answer: "Delaware", answeredByName: "Dana Okafor", review: { decision: "reviewed", outdated: false }, sourcePageNo: null },
      { rowId: rowB, versionId: v1, document: "Disclosure schedule.pdf", answer: '=HYPERLINK("https://example.test")', answeredByName: "Dana Okafor", review: null },
    ]);
    // Asked of the earlier version itself, or by Priya behind the wall, there is nothing to read.
    expect(await actions.listKeptAnswers(v1)).toEqual({ ok: true, kept: [] });
    as("priya");
    expect(await actions.listKeptAnswers(v2)).toEqual({ ok: true, kept: [] });
    as("sam");
    // The answers to the earlier wording aren't answers to this one: they show as earlier answers.
    expect(t.cells.map((c) => c.columnId)).toEqual([other]);
    expect(t.earlier.map((e) => [e.rowId, e.columnId, e.answer, e.version]).sort()).toEqual(
      [
        [rowA, v2, "Delaware", 1],
        [rowB, v2, '=HYPERLINK("https://example.test")', 1],
      ].sort(),
    );
    const list = await asViewer((q, v) => listReviewTablesOn(q, v.firm.id));
    expect(list.find((x) => x.id === tableId)).toMatchObject({ questions: 2, answered: 1 });
  });

  it("closes the earlier version, and says why", async () => {
    as("dana");
    const replaced = { ok: false, message: expect.stringMatching(/changed after you opened the table/) };
    expect(await actions.saveReviewCell(rowA, v1, "New York")).toMatchObject(replaced);
    const pages = await actions.listSourcePages(rowA);
    if (!pages.ok) throw new Error(pages.message);
    const first = pages.pages[0]!;
    expect(await actions.linkReviewSource(rowA, v1, { pageId: first.id, start: 0, end: 6, quote: first.text.slice(0, 6) })).toMatchObject(replaced);
    const seen = await db.asServer((q) => q.query<{ seen: string }>("select md5(concat_ws('|', c.answer, c.source_page_no, c.source_start, c.source_end, c.source_quote)) as seen from public.review_cells c where c.row_id = $1 and c.column_id = $2", [rowA, v1]));
    expect(await actions.decideReviewCell(rowA, v1, "needs_review", seen.rows[0]!.seen, "late")).toMatchObject(replaced);
    expect(await actions.editReviewQuestion(v1, { question: "Governing law?", answerType: "text", choices: null })).toMatchObject(replaced);
    // Clearing a kept answer says so; it doesn't read as cleared.
    expect(await actions.clearReviewCell(rowA, v1)).toMatchObject(replaced);
    expect(await actions.saveReviewCell(rowA, v1, "  ")).toMatchObject(replaced);
    expect(await actions.clearReviewCell(rowB, other)).toEqual({ ok: true });
    expect(await actions.editReviewQuestion(v2, { question: "Which state's law governs?", answerType: "choice", choices: ["Delaware", "New York"] })).toEqual({
      ok: false,
      message: "Change the question, its answer type or its choices first.",
    });
    // A new answer under the question as asked now takes the earlier one's place on screen.
    const saved = await actions.saveReviewCell(rowA, v2, "Delaware");
    expect(saved.ok && saved.cell).toMatchObject({ answer: "Delaware", answeredByName: "Dana Okafor", review: null });
    expect((await read(tableId))!.earlier.map((e) => e.rowId)).toEqual([rowB]);
  });

  it("exports the table as CSV with review state, sources and guarded formulas", async () => {
    as("dana");
    const page = await actions.listSourcePages(rowA);
    if (!page.ok) throw new Error(page.message);
    // An earlier test in this file rewrote the first record's page.
    const text = page.pages[0]!.text;
    await actions.linkReviewSource(rowA, v2, { pageId: page.pages[0]!.id, start: 0, end: 6, quote: text.slice(0, 6) });
    const seen = (await read(tableId))!.cells.find((c) => c.rowId === rowA && c.columnId === v2)!.seen;
    await actions.decideReviewCell(rowA, v2, "reviewed", seen);
    await actions.saveReviewCell(rowB, v2, "New York");
    await actions.excludeReviewRow(rowB, "A duplicate of the signed copy");

    const res = await exportTable(tableId, "csv");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="Versions law - review table - \d{4}-\d{2}-\d{2}\.csv"/);
    const csv = await res.text();
    const lines = csv.replace(/^﻿/, "").trimEnd().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(
      '"Document","Document status","Which state\'s law governs? (version 2)","Which state\'s law governs? (version 2): review","Which state\'s law governs? (version 2): source","Purchase price","Purchase price: review","Purchase price: source"',
    );
    expect(lines[1]).toMatch(/^"Purchase agreement\.pdf","","Delaware","Reviewed by Dana Okafor, [^"]+","Purchase agreement\.pdf, p\. 1(?: \(text version \d+\))?: ""[^"]{6}"" https:\/\/spector\.test\/matters\/[0-9a-f-]+\/records\/[0-9a-f-]+\?p=1&s=0-6&r=\d+#passage",-1200\.5,"Not reviewed",""$/);
    expect(lines[2]).toMatch(/^"Disclosure schedule\.pdf","Excluded from review: A duplicate of the signed copy \(Dana Okafor, [^"]+\)","New York","Not reviewed","","","",""$/);
  });

  it("exports the same table as an Excel file", async () => {
    as("sam");
    const res = await exportTable(tableId, "xlsx");
    expect(res.status).toBe(200);
    const bytes = new Uint8Array(await res.arrayBuffer());
    // A zip, stored: its sheet's text is in the bytes as written.
    expect([...bytes.slice(0, 2)]).toEqual([0x50, 0x4b]);
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("Purchase agreement.pdf");
    expect(text).toContain("<v>-1200.5</v>");
    expect(text).toContain("Excluded from review: A duplicate of the signed copy");
  });

  it("exports nothing of the walled table for Priya, and a table she can read in full", async () => {
    as("priya");
    for (const format of ["csv", "xlsx"]) {
      const res = await exportTable(tableId, format);
      expect(res.status).toBe(404);
      const body = await res.text();
      expect(body).toBe(JSON.stringify({ message: "This table wasn't found." }));
      expect(body).not.toMatch(/Purchase agreement|Disclosure schedule|Delaware/);
    }
    // The same answer as a table that was never made.
    expect((await exportTable("0badc0de-0000-4000-8000-000000000000", "csv")).status).toBe(404);
    expect(await actions.editReviewQuestion(v2, { question: "Mine?", answerType: "text", choices: null })).toMatchObject({ ok: false });

    // The control: on a matter she can read, her export carries its rows.
    const filed = await fileRecord(db, { userId: priya, firmId }, lease, { name: "Lease.pdf", sha256: "c".repeat(64), bytes: 1000 });
    if (filed.outcome !== "filed") throw new Error(filed.outcome);
    await writeRecordPages(db, filed.id, [{ pageNo: 1, text: "The term is five years.", textSource: "layer", quality: "ok" }]);
    const made = await actions.createReviewTable({ matterId: lease, name: "Lease review" });
    if (!made.ok) throw new Error(made.message);
    const q = await actions.addReviewQuestion(made.id, { question: "Term", answerType: "text", choices: null });
    await actions.addReviewDocuments(made.id, [filed.id]);
    const row = (await read(made.id))!.documents[0]!.id;
    await actions.saveReviewCell(row, q.ok ? q.id : "", "Five years");
    const mine = await exportTable(made.id, "csv");
    expect(mine.status).toBe(200);
    expect(await mine.text()).toContain('"Lease.pdf","","Five years","Not reviewed",""');
  });

  it("refuses a visitor and an unknown format", async () => {
    member = null;
    expect((await exportTable(tableId, "csv")).status).toBe(401);
    as("dana");
    expect((await exportTable(tableId, "pdf")).status).toBe(404);
  });
});
