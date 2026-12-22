import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { correctRecordPageText, fileRecord, memberOf, openLocalDb, SEED, seedLocalFirm, writeRecordPages, type LocalDb, type MemberRow } from "@spector/db";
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
