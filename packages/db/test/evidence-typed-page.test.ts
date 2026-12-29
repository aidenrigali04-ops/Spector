import { citedReading, readingNow } from "@spector/core";
import { beforeAll, describe, expect, it } from "vitest";
import {
  claimRecordProcessing,
  compareRecordPage,
  correctRecordPageText,
  fileRecord,
  finishRecordProcessing,
  getRecord,
  getRecordReview,
  listPageCorrections,
  listRecordPages,
  listRecordReviewPages,
  matterRecordScope,
  pageReadings,
  pickRecordPassage,
  readRecordPageSpan,
  readUnreadPage,
  removeRecord,
  retryRecordProcessing,
  runRecordReview,
  searchRecordPages,
  searchRecords,
  SEED,
  startRecordReview,
  typeInRecordPage,
  writeRecordPages,
  type SpectorDb,
} from "../src";
import { asAnon, asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Case Review: a person types in a page nobody could read. It says for good that a person typed it, its history keeps
 * who and when, and only somebody who works on the matter may.
 */
const { dana, sam, priya } = SEED.people;
const danaM = { userId: dana, firmId: SEED.firmId };
const samM = { userId: sam, firmId: SEED.firmId };
const priyaM = { userId: priya, firmId: SEED.firmId };
const contract = SEED.matters.contractDispute; // open to the firm
const ridgeway = SEED.matters.ridgewayAcquisition; // walled: Dana and Sam

const FAINT = "Fax too faint";
const TYPED = "Received by the clerk, March 3, 2026.\nFiled under seal.";
const unread = (pageNo: number, over: object = {}) =>
  ({ pageNo, text: "", textSource: "none" as const, quality: "unreadable" as const, qualityReason: FAINT, rotation: 90 as const, imageHash: "00ff00ff00ff00ff", imagePath: `p${pageNo}.png`, ...over });
const read = (pageNo: number, over: object = {}) => ({ pageNo, text: "Orthopedic follow up.", textSource: "ocr" as const, quality: "ok" as const, ...over });

let pg: TestPg;
let db: SpectorDb;
let n = 0;

async function record(matter: string, pages: Parameters<typeof writeRecordPages>[2]): Promise<string> {
  n += 1;
  const r = await fileRecord(db, danaM, matter, { name: `Fax ${n}.pdf`, sha256: n.toString(16).padStart(64, "0"), bytes: 100 });
  if (r.outcome !== "filed") throw new Error(r.outcome);
  await claimRecordProcessing(db, r.id);
  await writeRecordPages(db, r.id, pages);
  await finishRecordProcessing(db, r.id);
  return r.id;
}
const page = async (fileId: string, pageNo = 1) => (await listRecordPages(db, danaM, fileId)).find((p) => p.pageNo === pageNo)!;
const raw = async (id: string) => (await pg.query<Record<string, unknown>>("select * from public.evidence_pages where id = $1", [id])).rows[0]!;
const logged = async (target: string) =>
  (await pg.query<{ action: string; summary: string; actor: string; detail: string }>(
    "select action, summary, actor_id::text as actor, to_jsonb(e)::text as detail from public.audit_events e where target_type = 'evidence_file' and target_id = $1 order by id", [target])).rows;
const refusal = (p: Promise<unknown>) => p.then(() => "ok", (e: Error & { code?: string; hint?: string }) => ({ code: e.code, hint: e.hint, message: e.message }));

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 120_000);

describe("typing in a page nobody could read", () => {
  it("gives it that text as its next revision, marked as typed, and changes nothing else about it", async () => {
    const id = await record(contract, [unread(1)]);
    const before = await raw((await page(id)).id);
    expect(await typeInRecordPage(db, priyaM, { pageId: before.id as string, revision: 1, text: TYPED })).toBe("saved");
    const after = await raw(before.id as string);
    expect(Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k])).sort()).toEqual(["quality", "quality_reason", "search", "text", "text_revision", "text_source"]);
    expect(await page(id)).toMatchObject({ text: TYPED, textSource: "typed", quality: "typed", qualityReason: "A person typed in this page's text, because Spector couldn't read the page.", textRevision: 2 });
  });

  it("keeps who typed it and when, and that it was unread and why; the log has a line without the words", async () => {
    const id = await record(contract, [unread(1)]);
    expect(await typeInRecordPage(db, priyaM, { pageId: (await page(id)).id, revision: 1, text: TYPED })).toBe("saved");
    const [typed, ...rest] = await listPageCorrections(db, danaM, id);
    expect(rest).toEqual([]);
    expect(typed).toMatchObject({ pageNo: 1, revision: 1, text: "", typed: true, reason: FAINT, byName: "Priya Natarajan" });
    expect(Math.abs(Date.now() - Date.parse(typed!.at))).toBeLessThan(120_000);
    const lines = (await logged(id)).filter((l) => l.action.startsWith("evidence.page_"));
    expect(lines).toEqual([expect.objectContaining({ action: "evidence.page_typed", summary: `Typed in the text of page 1 of the record Fax ${n}.pdf, which couldn't be read`, actor: priya })]);
    expect(lines[0]!.detail).not.toContain("clerk");
  });

  it("stays typed when it's corrected or compared, and its history tells the two apart", async () => {
    const id = await record(contract, [unread(1)]);
    const { id: pageId } = await page(id);
    await typeInRecordPage(db, danaM, { pageId, revision: 1, text: TYPED });
    expect(await compareRecordPage(db, samM, { pageId, revision: 2, start: 0, end: 10, outcome: "matches" })).toBe("saved");
    expect(await correctRecordPageText(db, samM, { pageId, revision: 2, text: `${TYPED} Page 1 of 2.`, reason: "A line was missed" })).toBe("saved");
    expect(await page(id)).toMatchObject({ quality: "typed", textSource: "typed", textRevision: 3 });
    expect((await listPageCorrections(db, danaM, id)).map((c) => [c.revision, c.typed, c.text])).toEqual([[2, false, TYPED], [1, true, ""]]);
  });

  it("is told apart from a reading of Spector's that came before it", async () => {
    const id = await record(contract, [unread(1, { qualityReason: "Not read yet" })]);
    expect(await readUnreadPage(db, dana, id, 1, unread(1))).toBe("saved");
    expect(await typeInRecordPage(db, danaM, { pageId: (await page(id)).id, revision: 2, text: TYPED })).toBe("saved");
    expect((await listPageCorrections(db, danaM, id)).map((c) => [c.revision, c.typed, c.reason])).toEqual([[2, true, FAINT], [1, false, "Not read yet"]]);
  });
});

describe("what can't be typed in", () => {
  it("a page that has text, however it got it, or one that's blank or a repeat", async () => {
    const id = await record(contract, [read(1), read(2, { quality: "low_confidence", qualityReason: "Faint" }), { pageNo: 3, text: "", textSource: "none", quality: "blank", qualityReason: "Blank page" }, unread(4)]);
    for (const pageNo of [1, 2, 3]) expect(await typeInRecordPage(db, danaM, { pageId: (await page(id, pageNo)).id, revision: 1, text: TYPED })).toBe("stale");
    // Typed in twice, or typed and read, at once: one is kept, and nobody's words are written over.
    const { id: pageId } = await page(id, 4);
    const both = await Promise.all([
      typeInRecordPage(db, danaM, { pageId, revision: 1, text: "Dana's words." }),
      typeInRecordPage(db, samM, { pageId, revision: 1, text: "Sam's words." }),
      readUnreadPage(db, dana, id, 1, read(4)),
    ]);
    expect([...both].sort()).toEqual(["saved", "stale", "stale"]);
    for (const revision of [1, 2]) expect(await typeInRecordPage(db, danaM, { pageId, revision, text: "Again." })).toBe("stale");
    if ((await page(id, 4)).quality === "typed") expect(await readUnreadPage(db, dana, id, 2, read(4))).toBe("stale");
  });

  it("nothing, only spaces, or more than a page keeps", async () => {
    const id = await record(contract, [unread(1)]);
    const { id: pageId } = await page(id);
    for (const text of ["", " \n\t ", "x".repeat(200_001)]) {
      expect(await typeInRecordPage(db, danaM, { pageId, revision: 1, text })).toBe("invalid");
      expect((await db.asMember(dana, (q) => q.query<{ v: string }>("select public.type_in_record_page($1, 1, $2) as v", [pageId, text]))).rows[0]!.v).toBe("invalid");
    }
    expect(await page(id)).toMatchObject({ quality: "unreadable", textRevision: 1 });
    expect(await listPageCorrections(db, danaM, id)).toEqual([]);
  });

  it("no page is written as typed from the start, nor half typed", async () => {
    const id = await record(contract, [unread(1)]);
    await expect(writeRecordPages(db, id, [{ pageNo: 2, text: TYPED, textSource: "typed", quality: "typed" }])).rejects.toMatchObject({ code: "23514" });
    await expect(writeRecordPages(db, id, [{ pageNo: 2, text: TYPED, textSource: "typed", quality: "ok" }])).rejects.toMatchObject({ code: "23514" });
    // Nor by the server, or by a setting alone.
    const { id: pageId } = await page(id);
    await expect(pg.query("update public.evidence_pages set text = 'x', text_source = 'typed', quality = 'typed', text_revision = 2 where id = $1", [pageId])).rejects.toThrow(/never changes/);
    await expect(
      asUser(pg, dana, async (tx) => {
        await tx.query("select set_config('spector.page_typing', $1, true)", [pageId]);
        await tx.query("update public.evidence_pages set text = 'x' where id = $1", [pageId]);
      }),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("who may type in a page", () => {
  it("somebody who can open the matter; the others are told there's no such page", async () => {
    const id = await record(ridgeway, [unread(1)]);
    const { id: pageId } = await page(id);
    expect(await typeInRecordPage(db, priyaM, { pageId, revision: 1, text: TYPED })).toBe("not_allowed");
    expect(await typeInRecordPage(db, priyaM, { pageId: "0badc0de-0000-4000-8000-000000000000", revision: 1, text: TYPED })).toBe("not_allowed");
    expect(await page(id)).toMatchObject({ quality: "unreadable", text: "" });
    expect(await typeInRecordPage(db, samM, { pageId, revision: 1, text: TYPED })).toBe("saved");
  });

  it("not somebody the matter was shared with to look at", async () => {
    const own = (await pg.query<{ id: string }>(
      `insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by)
       select workspace_id, client_id, 'Shared to look at', 'team', $2, $2 from public.matters where id = $1 returning id::text as id`, [contract, dana])).rows[0]!.id;
    const id = await record(own, [unread(1)]);
    const { id: pageId } = await page(id);
    await pg.query(
      `insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by) values ($1, $2, $3, 'viewer', $4)`,
      [SEED.firmId, priya, own, dana]);
    expect((await listRecordPages(db, priyaM, id)).map((p) => p.id)).toEqual([pageId]);
    expect(await refusal(typeInRecordPage(db, priyaM, { pageId, revision: 1, text: TYPED }))).toEqual({ code: "42501", hint: "view_only", message: "You can view this matter, not change it." });
    expect(await page(id)).toMatchObject({ quality: "unreadable", text: "", textRevision: 1 });
    expect(await listPageCorrections(db, danaM, id)).toEqual([]);
  });

  it("not on a record that was removed, and nobody who isn't signed in, the server included", async () => {
    const id = await record(contract, [unread(1)]);
    const { id: pageId } = await page(id);
    expect(await refusal(asAnon(pg, (tx) => tx.query("select public.type_in_record_page($1, 1, $2)", [pageId, TYPED])))).toMatchObject({ code: "42501" });
    expect(await refusal(db.asServer((q) => q.query("select public.type_in_record_page($1, 1, $2)", [pageId, TYPED])))).toMatchObject({ code: "42501", message: "only a signed-in person types in a page" });
    expect(await removeRecord(db, danaM, id)).toBe("ok");
    expect(await typeInRecordPage(db, danaM, { pageId, revision: 1, text: TYPED })).toBe("not_allowed");
    expect((await raw(pageId)).quality).toBe("unreadable");
  });
});

describe("a typed page everywhere else", () => {
  /** A matter of its own, open to the firm, so its pages can be counted. */
  const matter = async (name: string) =>
    (await pg.query<{ id: string }>(
      `insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by)
       select workspace_id, client_id, $3, access, $2, $2 from public.matters where id = $1 returning id::text as id`, [contract, dana, name])).rows[0]!.id;
  const type = async (fileId: string, pageNo: number, text = TYPED) =>
    expect(await typeInRecordPage(db, danaM, { pageId: (await page(fileId, pageNo)).id, revision: 1, text })).toBe("saved");

  it("is found by both searches, says it was typed, and is one of the matter's pages an answer counts", async () => {
    const m = await matter("Typed and searched");
    const id = await record(m, [read(1), unread(2), unread(3)]);
    expect((await matterRecordScope(db, danaM, m))!.pages).toBe(1);
    expect((await searchRecords(db, danaM, "seal", { matterId: m })).unread.pages).toBe(2);
    await type(id, 2);
    expect(await searchRecordPages(db, danaM, m, "filed under seal")).toEqual([expect.objectContaining({ fileId: id, pageNo: 2, quality: "typed", revision: 2, text: TYPED })]);
    const found = await searchRecords(db, danaM, "seal", { matterId: m });
    expect(found.unread.pages).toBe(1);
    expect(found.records).toEqual([expect.objectContaining({ id, best: [expect.objectContaining({ page: 2, quality: "typed" })] })]);
    // The count an answer gives as "of N readable" is of the pages search can find: read ones and typed ones.
    expect((await matterRecordScope(db, danaM, m))!.pages).toBe(2);
    expect(new Set((await searchRecordPages(db, danaM, m, "orthopedic seal")).map((p) => p.pageNo))).toEqual(new Set([1, 2]));
  });

  it("counts among the pages to look at when its record is read again, and the counts still add up", async () => {
    const id = await record(contract, [read(1), read(2, { textSource: "layer" }), unread(3), unread(4, { qualityReason: "Left for now" })]);
    await type(id, 3);
    expect(await retryRecordProcessing(db, danaM, id, "Left for now")).toBe("pages");
    expect(await readUnreadPage(db, dana, id, 1, { pageNo: 4, text: "Signed by both.", textSource: "ocr", quality: "ok" })).toBe("saved");
    await finishRecordProcessing(db, id);
    expect(await getRecord(db, danaM, id)).toMatchObject({ status: "ready", pageCount: 4, pagesText: 1, pagesOcr: 2, pagesFlagged: 1 });
  });

  it("stays left out of a review that had begun, which then doesn't stand for every page; a new one reads it, marked", async () => {
    const m = await matter("Typed and reviewed");
    const id = await record(m, [read(1), unread(2)]);
    const first = await startRecordReview(db, danaM, m, { question: "seal" });
    if (first.outcome !== "started") throw new Error(first.outcome);
    // Typed in while the review is running.
    await type(id, 2);
    await runRecordReview(db, danaM, first.id, (p) => ({ matched: p.text.includes("seal") }));
    const outcomes = async (review: string) => (await listRecordReviewPages(db, danaM, review)).map((p) => [p.pageNo, p.outcome, p.excludedReason, p.matched, p.typed]);
    expect((await outcomes(first.id)).map((o) => o.slice(0, 4))).toEqual([[1, "analyzed", null, false], [2, "excluded", "unreadable", null]]);
    expect(await getRecordReview(db, danaM, first.id)).toMatchObject({ status: "finished", changedPages: 1 });
    expect((await matterRecordScope(db, danaM, m))!.review).toMatchObject({ id: first.id, covers: false });

    const again = await startRecordReview(db, danaM, m, { question: "seal", refreshFrom: first.id });
    if (again.outcome !== "started") throw new Error(again.outcome);
    await runRecordReview(db, danaM, again.id, (p) => ({ matched: p.text.includes("seal") }));
    expect(await outcomes(again.id)).toEqual([[1, "analyzed", null, false, false], [2, "analyzed", null, true, true]]);
    expect(await getRecordReview(db, danaM, again.id)).toMatchObject({ status: "finished", changedPages: 0 });
    expect((await matterRecordScope(db, danaM, m))!.review).toMatchObject({ id: again.id, covers: true });
  });

  it("a quote taken from it is of that reading: corrected while an answer is being written, it reads as changed", async () => {
    const id = await record(contract, [unread(1)]);
    // Spector's own second reading, asked for before it was typed in and finished after, doesn't write over it.
    await type(id, 1, "Notice was given. Notice was given again.");
    expect(await readUnreadPage(db, dana, id, 1, { pageNo: 1, text: "Something else.", textSource: "ocr", quality: "ok" })).toBe("stale");
    const typed = await page(id);
    const span = { start: 0, end: 16, revision: typed.textRevision, ...citedReading("typed") };
    const now = async () => readingNow(span, (await pageReadings(db, danaM, [{ fileId: id, pageNo: 1 }])).get(`${id}:1`) ?? null);
    expect(await now()).toEqual({ quality: "low_confidence", typed: true, compared: null });
    // Which of the two places is meant can be said, as on any page.
    const quote = { pageId: typed.id, revision: 2, quote: "Notice was given" };
    expect(await pickRecordPassage(db, danaM, { ...quote, start: 18, end: 34 })).toBe("saved");
    expect(await correctRecordPageText(db, danaM, { pageId: typed.id, revision: 2, text: "Notice was not given. Notice was given again.", reason: "Left out a word" })).toBe("saved");
    expect(await now()).toMatchObject({ typed: true, changed: true });
    expect(await pickRecordPassage(db, danaM, { ...quote, start: 22, end: 38 })).toBe("stale");
  });

  it("is given to a connected AI app with the word for it", async () => {
    const id = await record(contract, [unread(1)]);
    await type(id, 1);
    const got = await readRecordPageSpan(db, danaM, { matterId: contract, recordId: id, from: 1 });
    expect(got).toMatchObject({ status: "ok", rows: [{ revision: "2", value: { page: 1, text: TYPED, textSource: "typed", quality: "typed" } }] });
  });
});
