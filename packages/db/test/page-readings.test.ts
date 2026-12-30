import { beforeAll, describe, expect, it } from "vitest";
import {
  claimRecordProcessing,
  compareRecordPage,
  correctRecordPageText,
  fileRecord,
  finishRecordProcessing,
  listPageComparisons,
  listPageCorrections,
  listRecordPages,
  pageReadings,
  removeRecord,
  searchRecordPages,
  SEED,
  writeRecordPages,
  type SpectorDb,
} from "../src";
import { createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Track D, slice 3: a page's text is one reading of its image. A person's comparison with the image is kept
 * against the exact reading and span; a correction keeps the reading it replaces and starts the page with no
 * comparisons; of two corrections to one reading, one wins. All of it sits behind the matter's wall.
 */
const { dana, sam, priya } = SEED.people;
const danaM = { userId: dana, firmId: SEED.firmId };
const samM = { userId: sam, firmId: SEED.firmId };
const priyaM = { userId: priya, firmId: SEED.firmId };
const ridgeway = SEED.matters.ridgewayAcquisition; // walled: Dana and Sam
const contract = SEED.matters.contractDispute; // open to the firm

let pg: TestPg;
let db: SpectorDb;

async function readyRecord(matter: string, c: string, name: string, pages: Parameters<typeof writeRecordPages>[2]): Promise<string> {
  const r = await fileRecord(db, danaM, matter, { name, sha256: c.repeat(64), bytes: 100 });
  if (r.outcome !== "filed") throw new Error(r.outcome);
  await claimRecordProcessing(db, r.id);
  await writeRecordPages(db, r.id, pages);
  await finishRecordProcessing(db, r.id);
  return r.id;
}

const SCAN = "Pt reports lumbar pain since 02/1O/2026, before the collision.";
const FIXED = "Pt reports lumbar pain since 02/10/2026, before the collision.";

let er: string;
let walled: string;
const page = async (fileId: string, pageNo: number, as = danaM) => (await listRecordPages(db, as, fileId)).find((p) => p.pageNo === pageNo)!;
const auditActions = async (target: string) =>
  (await pg.query<{ action: string }>("select action from public.audit_events where target_type = 'evidence_file' and target_id = $1 order by id", [target])).rows.map((r) => r.action);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  er = await readyRecord(contract, "a", "Clinic notes.pdf", [
    { pageNo: 1, text: "Emergency department note 03/03/2026. Lumbar strain after a rear-end collision.", textSource: "layer", quality: "ok" },
    { pageNo: 2, text: SCAN, textSource: "ocr", quality: "low_confidence", qualityReason: "Some words are illegible" },
    { pageNo: 3, text: "", textSource: "none", quality: "unreadable", qualityReason: "Too faint" },
  ]);
  walled = await readyRecord(ridgeway, "b", "Diligence summary.pdf", [
    { pageNo: 1, text: "Seller's lumbar injury claim summary.", textSource: "ocr", quality: "low_confidence", qualityReason: "Faint" },
  ]);
}, 120_000);

describe("a page's reading", () => {
  it("starts at revision 1, and search says which reading its text is", async () => {
    expect((await page(er, 2)).textRevision).toBe(1);
    const hits = await searchRecordPages(db, danaM, contract, "lumbar pain collision");
    expect(hits.find((h) => h.pageNo === 2)).toMatchObject({ quality: "low_confidence", revision: 1 });
  });

  it("how the pages read now: quality, revision and no comparisons yet", async () => {
    const now = await pageReadings(db, danaM, [{ fileId: er, pageNo: 1 }, { fileId: er, pageNo: 2 }, { fileId: er, pageNo: 2 }, { fileId: er, pageNo: 99 }]);
    expect([...now.keys()].sort()).toEqual([`${er}:1`, `${er}:2`]);
    expect(now.get(`${er}:2`)).toEqual({ fileId: er, pageNo: 2, quality: "low_confidence", revision: 1, printedPage: null, comparisons: [] });
  });
});

describe("comparing a passage with the page image", () => {
  it("records who compared which span of which reading, newest first, and audits it", async () => {
    const p = await page(er, 2);
    expect(await compareRecordPage(db, priyaM, { pageId: p.id, revision: 1, start: 0, end: 20, outcome: "differs" })).toBe("saved");
    expect(await compareRecordPage(db, samM, { pageId: p.id, revision: 1, start: 0, end: SCAN.length, outcome: "matches" })).toBe("saved");
    const list = await listPageComparisons(db, danaM, er);
    expect(list.map((c) => [c.pageNo, c.revision, c.start, c.end, c.outcome])).toEqual([
      [2, 1, 0, SCAN.length, "matches"],
      [2, 1, 0, 20, "differs"],
    ]);
    expect(list[0]!.byName).not.toBe("");
    expect((await pageReadings(db, danaM, [{ fileId: er, pageNo: 2 }])).get(`${er}:2`)!.comparisons).toEqual([
      { start: 0, end: SCAN.length, outcome: "matches" },
      { start: 0, end: 20, outcome: "differs" },
    ]);
    expect((await auditActions(er)).filter((a) => a === "evidence.page_compared")).toHaveLength(2);
  });

  it("refuses a span outside the text, an unknown outcome and a page with no usable text", async () => {
    const p = await page(er, 2);
    expect(await compareRecordPage(db, danaM, { pageId: p.id, revision: 1, start: 5, end: 5, outcome: "matches" })).toBe("invalid");
    expect(await compareRecordPage(db, danaM, { pageId: p.id, revision: 1, start: 0, end: 5000, outcome: "matches" })).toBe("invalid");
    expect(await compareRecordPage(db, danaM, { pageId: p.id, revision: 1, start: 0, end: 5, outcome: "fine" as never })).toBe("invalid");
    const faint = await page(er, 3);
    expect(await compareRecordPage(db, danaM, { pageId: faint.id, revision: 1, start: 0, end: 1, outcome: "matches" })).toBe("invalid");
  });

  it("refuses a comparison of a reading that has been replaced", async () => {
    const p = await page(er, 1);
    expect(await compareRecordPage(db, danaM, { pageId: p.id, revision: 2, start: 0, end: 5, outcome: "matches" })).toBe("stale");
    // A span longer than the current text, from another reading, is stale too, not invalid.
    expect(await compareRecordPage(db, danaM, { pageId: p.id, revision: 2, start: 0, end: 5000, outcome: "matches" })).toBe("stale");
  });
});

describe("correcting a page's text", () => {
  it("saves a new reading, keeps the one it replaced, and clears earlier comparisons from the current reading", async () => {
    const p = await page(er, 2);
    expect(await correctRecordPageText(db, priyaM, { pageId: p.id, revision: 1, text: FIXED, reason: "The date read 1O for 10" })).toBe("saved");
    const after = await page(er, 2);
    expect(after).toMatchObject({ id: p.id, text: FIXED, textRevision: 2, quality: "low_confidence" });
    expect(await listPageCorrections(db, danaM, er)).toEqual([
      expect.objectContaining({ pageNo: 2, revision: 1, text: SCAN, reason: "The date read 1O for 10" }),
    ]);
    const kept = await pg.query<{ text: string }>("select text from public.evidence_page_texts where page_id = $1 and revision = 1", [p.id]);
    expect(kept.rows[0]!.text).toBe(SCAN);
    // The comparisons were of reading 1: none stands for reading 2.
    expect(await listPageComparisons(db, danaM, er)).toEqual([]);
    expect((await pageReadings(db, danaM, [{ fileId: er, pageNo: 2 }])).get(`${er}:2`)).toMatchObject({ revision: 2, comparisons: [] });
    // Search reads the corrected text.
    expect((await searchRecordPages(db, danaM, contract, "lumbar pain collision")).find((h) => h.pageNo === 2)).toMatchObject({ revision: 2, text: FIXED });
  });

  it("the audit line names the page and revisions, never the text or the reason", async () => {
    const row = await pg.query<{ details: Record<string, unknown>; summary: string }>(
      "select detail as details, summary from public.audit_events where action = 'evidence.page_corrected' and target_id = $1",
      [er],
    );
    expect(row.rows).toHaveLength(1);
    expect(row.rows[0]!.details).toEqual({ page: 2, from_revision: 1, to_revision: 2 });
    expect(JSON.stringify(row.rows[0])).not.toContain("lumbar");
  });

  it("of two people correcting the same reading, one wins and the other is told it is stale", async () => {
    const p = await page(er, 1);
    const [a, b] = await Promise.all([
      correctRecordPageText(db, danaM, { pageId: p.id, revision: 1, text: "Dana's reading of the note.", reason: "Typo" }),
      correctRecordPageText(db, samM, { pageId: p.id, revision: 1, text: "Sam's reading of the note.", reason: "Typo" }),
    ]);
    expect([a, b].sort()).toEqual(["saved", "stale"]);
    const after = await page(er, 1);
    expect(after.textRevision).toBe(2);
    expect(after.text).toBe(a === "saved" ? "Dana's reading of the note." : "Sam's reading of the note.");
  });

  it("refuses an empty text, the same text, no reason, and a page that was never read", async () => {
    const p = await page(er, 2);
    const revision = p.textRevision;
    expect(await correctRecordPageText(db, danaM, { pageId: p.id, revision, text: "   ", reason: "x" })).toBe("invalid");
    expect(await correctRecordPageText(db, danaM, { pageId: p.id, revision, text: p.text, reason: "x" })).toBe("invalid");
    expect(await correctRecordPageText(db, danaM, { pageId: p.id, revision, text: "New", reason: " " })).toBe("invalid");
    const faint = await page(er, 3);
    expect(await correctRecordPageText(db, danaM, { pageId: faint.id, revision: 1, text: "Typed from the image", reason: "x" })).toBe("invalid");
  });

  it("a member can't change a page any other way", async () => {
    const p = await page(er, 2);
    await expect(db.asMember(dana, (q) => q.query("update public.evidence_pages set text = 'x', text_revision = text_revision + 1 where id = $1", [p.id]))).rejects.toThrow();
    await expect(
      db.asMember(dana, async (q) => {
        await q.query("select set_config('spector.page_correction', $1, true)", [p.id]);
        return q.query("update public.evidence_pages set text = 'x', text_revision = text_revision + 1 where id = $1", [p.id]);
      }),
    ).rejects.toThrow();
    await expect(db.asMember(dana, (q) => q.query("insert into public.evidence_page_comparisons (page_id, workspace_id, matter_id, revision, span_start, span_end, outcome, compared_by) values ($1, $2, $3, 2, 0, 1, 'matches', $4)", [p.id, SEED.firmId, contract, dana]))).rejects.toThrow();
    // The server still can't rewrite a page outside a correction.
    await expect(pg.query("update public.evidence_pages set quality = 'ok', quality_reason = null where id = $1", [p.id])).rejects.toThrow(/never changes/);
  });
});

describe("the wall", () => {
  it("a walled matter's page answers like a missing one, for every read and write", async () => {
    const p = await page(walled, 1);
    const missing = "00000000-0000-4000-8000-000000000000";
    for (const pageId of [p.id, missing]) {
      expect(await compareRecordPage(db, priyaM, { pageId, revision: 1, start: 0, end: 5, outcome: "matches" })).toBe("not_allowed");
      expect(await correctRecordPageText(db, priyaM, { pageId, revision: 1, text: "Mine now", reason: "x" })).toBe("not_allowed");
    }
    expect(await compareRecordPage(db, danaM, { pageId: p.id, revision: 1, start: 0, end: 5, outcome: "matches" })).toBe("saved");
    expect(await listPageComparisons(db, priyaM, walled)).toEqual([]);
    expect(await listPageCorrections(db, priyaM, walled)).toEqual([]);
    expect((await pageReadings(db, priyaM, [{ fileId: walled, pageNo: 1 }])).size).toBe(0);
    expect((await pageReadings(db, danaM, [{ fileId: walled, pageNo: 1 }])).size).toBe(1);
    const seen = await db.asMember(priya, (q) => q.query("select 1 from public.evidence_page_comparisons"));
    expect(seen.rows.every(() => true) && (await db.asMember(priya, (q) => q.query("select 1 from public.evidence_page_comparisons where matter_id = $1", [ridgeway]))).rows).toEqual([]);
  });

  it("a removed record's pages are neither read nor written", async () => {
    const gone = await readyRecord(contract, "c", "Old bill.pdf", [{ pageNo: 1, text: "Chiropractic invoice for spinal adjustment.", textSource: "ocr", quality: "low_confidence", qualityReason: "Faint" }]);
    const p = await page(gone, 1);
    await removeRecord(db, danaM, gone);
    expect(await compareRecordPage(db, danaM, { pageId: p.id, revision: 1, start: 0, end: 5, outcome: "matches" })).toBe("not_allowed");
    expect(await correctRecordPageText(db, danaM, { pageId: p.id, revision: 1, text: "Changed", reason: "x" })).toBe("not_allowed");
    expect((await pageReadings(db, danaM, [{ fileId: gone, pageNo: 1 }])).size).toBe(0);
  });
});
