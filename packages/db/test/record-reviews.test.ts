import { pageMatchesQuestion } from "@spector/core";
import { beforeAll, describe, expect, it } from "vitest";
import {
  claimRecordProcessing,
  fileRecord,
  finishRecordProcessing,
  getRecordReview,
  latestRecordReview,
  listRecordReviewPages,
  matterRecordScope,
  correctRecordPageText,
  recordPageOutcome,
  removeFromTeam,
  removeRecord,
  restoreRecord,
  retryFailedReviewPages,
  runRecordReview,
  searchRecordPages,
  SEED,
  startRecordReview,
  writeRecordPages,
  type PageAnalyzer,
  type SpectorDb,
} from "../src";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Phase D, slice 5: "Review all records" accounts for every page. The bug it answers: all eight pages of a record
 * match "lumbar pain", chat quotes pages 1 to 6, and only page 7 shows the symptoms began before the accident.
 */
const { dana, sam, priya } = SEED.people;
const danaM = { userId: dana, firmId: SEED.firmId };
const samM = { userId: sam, firmId: SEED.firmId };
const priyaM = { userId: priya, firmId: SEED.firmId };
const contract = SEED.matters.contractDispute; // open to the firm
const ridgeway = SEED.matters.ridgewayAcquisition; // walled: Dana and Sam

let pg: TestPg;
let db: SpectorDb;

async function readyRecord(matter: string, c: string, name: string, pages: Parameters<typeof writeRecordPages>[2], who = danaM): Promise<string> {
  const r = await fileRecord(db, who, matter, { name, sha256: c.repeat(64), bytes: 100 });
  if (r.outcome !== "filed") throw new Error(r.outcome);
  await claimRecordProcessing(db, r.id);
  await writeRecordPages(db, r.id, pages);
  await finishRecordProcessing(db, r.id);
  return r.id;
}

const EIGHT = Array.from({ length: 8 }, (_, i) => ({
  pageNo: i + 1,
  text:
    i === 6
      ? "Visit 01/10/2026, before the collision: patient reports lumbar pain for two weeks."
      : `Visit ${i + 1} after the collision of 03/03/2026: lumbar pain, improving.`,
  textSource: "layer" as const,
  quality: "ok" as const,
}));

const analyze: PageAnalyzer = (page, question) => ({ matched: question ? pageMatchesQuestion(page.text, question) : null });

let chart: string;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  chart = await readyRecord(contract, "a", "Clinic chart.pdf", EIGHT);
}, 120_000);

describe("review all records (D5)", () => {
  it("search quotes six pages; the review stops after page 6, resumes twice and accounts for all eight, page 7 included", async () => {
    // Fast search still answers questions, from the best few pages.
    expect((await searchRecordPages(db, danaM, contract, "lumbar pain", 6)).length).toBe(6);

    const started = await startRecordReview(db, danaM, contract, { question: "lumbar pain" });
    if (started.outcome !== "started") throw new Error(started.outcome);
    const id = started.id;

    const first = await runRecordReview(db, danaM, id, analyze, { maxPages: 6 });
    expect(first.decided).toBe(6);
    expect(first.review).toMatchObject({ status: "running", pagesTotal: 8, counts: { analyzed: 6, pending: 2, excluded: 0, failed: 0 } });

    const second = await runRecordReview(db, danaM, id, analyze, { maxPages: 1 });
    expect(second.decided).toBe(1);
    const third = await runRecordReview(db, danaM, id, analyze);
    expect(third.decided).toBe(1);
    expect(third.review).toMatchObject({ status: "finished", counts: { analyzed: 8, pending: 0 } });
    // Resuming a finished review decides nothing more.
    expect((await runRecordReview(db, danaM, id, analyze)).decided).toBe(0);

    const pages = await listRecordReviewPages(db, danaM, id);
    expect(pages.map((p) => p.pageKey)).toEqual(EIGHT.map((p) => `${chart}:${p.pageNo}`));
    expect(new Set(pages.map((p) => p.pageId)).size).toBe(8);
    expect(pages.every((p) => p.outcome === "analyzed" && p.matched === true)).toBe(true);
    expect(pages[6]).toMatchObject({ pageNo: 7, outcome: "analyzed", matched: true });
  });

  it("never counts a page twice, and the database refuses to change a decided outcome", async () => {
    const started = await startRecordReview(db, danaM, contract);
    if (started.outcome !== "started") throw new Error(started.outcome);
    const [p1] = await listRecordReviewPages(db, danaM, started.id);
    expect(await recordPageOutcome(db, danaM, started.id, p1!.pageId, { outcome: "analyzed", matched: null })).toBe("ok");
    expect(await recordPageOutcome(db, danaM, started.id, p1!.pageId, { outcome: "failed", failure: "again" })).toBe("decided");
    await expect(
      db.asServer((q) =>
        q.query("update public.record_review_pages set outcome = 'failed', failure = 'x' where review_id = $1 and page_id = $2", [started.id, p1!.pageId]),
      ),
    ).rejects.toMatchObject({ code: "23514" });
    // The manifest never changes.
    await expect(
      db.asServer((q) => q.query("update public.record_review_pages set page_no = 9 where review_id = $1 and page_id = $2", [started.id, p1!.pageId])),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("excludes blank, unreadable and repeated pages with the reason, a repeat pointing at its page", async () => {
    const matter = SEED.matters.leaseRenewal;
    const fileId = await readyRecord(matter, "b", "Mixed.pdf", [
      { pageNo: 1, text: "Intake note.", textSource: "layer", quality: "ok" },
      { pageNo: 2, text: "", textSource: "none", quality: "blank", qualityReason: "Blank page" },
      { pageNo: 3, text: "", textSource: "none", quality: "unreadable", qualityReason: "Too faint" },
      { pageNo: 4, text: "Intake note.", textSource: "layer", quality: "duplicate", qualityReason: "Repeats page 1", duplicateOfPage: 1 },
    ]);
    const started = await startRecordReview(db, danaM, matter);
    if (started.outcome !== "started") throw new Error(started.outcome);
    const before = await getRecordReview(db, danaM, started.id);
    expect(before?.counts).toMatchObject({ excluded: 3, pending: expect.any(Number) });
    const pages = (await listRecordReviewPages(db, danaM, started.id)).filter((p) => p.fileId === fileId);
    expect(pages.map((p) => [p.pageNo, p.outcome, p.excludedReason])).toEqual([
      [1, "pending", null],
      [2, "excluded", "blank"],
      [3, "excluded", "unreadable"],
      [4, "excluded", "duplicate"],
    ]);
    expect(pages[3]).toMatchObject({ canonicalPageId: pages[0]!.pageId, canonical: { fileName: "Mixed.pdf", pageNo: 1 } });
  });

  it("records a page the reader couldn't read as failed, and can try it again", async () => {
    const matter = SEED.matters.ridgewayAcquisition;
    await readyRecord(matter, "c", "Diligence.pdf", [
      { pageNo: 1, text: "Seller summary.", textSource: "layer", quality: "ok" },
      { pageNo: 2, text: "Schedule of claims.", textSource: "layer", quality: "ok" },
    ]);
    const started = await startRecordReview(db, danaM, matter);
    if (started.outcome !== "started") throw new Error(started.outcome);
    const flaky: PageAnalyzer = (page) => {
      if (page.pageNo === 2) throw new Error("reader down");
      return { matched: null };
    };
    const run = await runRecordReview(db, danaM, started.id, flaky);
    expect(run.review).toMatchObject({ status: "running", counts: { analyzed: 1, failed: 1, pending: 0 } });
    const failed = (await listRecordReviewPages(db, danaM, started.id)).find((p) => p.outcome === "failed");
    expect(failed).toMatchObject({ pageNo: 2, failure: "The review couldn't read this page." });
    expect(await retryFailedReviewPages(db, danaM, started.id)).toBe(1);
    const again = await runRecordReview(db, danaM, started.id, analyze);
    expect(again.review).toMatchObject({ status: "finished", counts: { analyzed: 2, failed: 0 } });
  });

  it("walls: a walled colleague can't start, see, list or write a review", async () => {
    const started = await startRecordReview(db, danaM, ridgeway);
    if (started.outcome !== "started") throw new Error(started.outcome);
    expect(await startRecordReview(db, priyaM, ridgeway)).toEqual({ outcome: "not_found" });
    expect(await getRecordReview(db, priyaM, started.id)).toBeNull();
    expect(await latestRecordReview(db, priyaM, ridgeway)).toBeNull();
    expect(await listRecordReviewPages(db, priyaM, started.id)).toEqual([]);
    const [p] = await listRecordReviewPages(db, danaM, started.id);
    expect(await recordPageOutcome(db, priyaM, started.id, p!.pageId, { outcome: "analyzed", matched: null })).toBe("not_found");
    expect((await runRecordReview(db, priyaM, started.id, analyze)).review).toBeNull();
    // Members never write reviews directly, even on an open matter.
    await expect(
      asUser(pg, dana, (tx) => tx.query("insert into public.record_reviews (matter_id, workspace_id, started_by) values ($1, $2, $3)", [contract, SEED.firmId, dana])),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      asUser(pg, dana, (tx) => tx.query("update public.record_review_pages set outcome = 'analyzed', decided_at = now() where review_id = $1", [started.id])),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("rechecks access before each write: a member removed mid-run stops, and nothing more is written", async () => {
    const matter = SEED.matters.ridgewayAcquisition;
    const started = await startRecordReview(db, samM, matter);
    if (started.outcome !== "started") throw new Error(started.outcome);
    let seen = 0;
    const leaving: PageAnalyzer = async () => {
      seen += 1;
      if (seen === 1) expect(await removeFromTeam(db, danaM, matter, sam)).toBe("ok");
      return { matched: null };
    };
    const run = await runRecordReview(db, samM, started.id, leaving);
    expect(run).toEqual({ decided: 0, review: null });
    const asDana = await getRecordReview(db, danaM, started.id);
    expect(asDana?.counts.analyzed).toBe(0);
  });

  it("a record filed after the review makes it stale; a refresh covers it and keeps what was read", async () => {
    const started = await startRecordReview(db, danaM, contract, { question: "lumbar pain" });
    if (started.outcome !== "started") throw new Error(started.outcome);
    await runRecordReview(db, danaM, started.id, analyze);
    const before = await getRecordReview(db, danaM, started.id);
    expect(before).toMatchObject({ newRecords: 0, removedRecords: 0 });

    const late = await readyRecord(contract, "d", "Late PT notes.pdf", [{ pageNo: 1, text: "Physical therapy, lumbar.", textSource: "layer", quality: "ok" }]);
    expect((await getRecordReview(db, danaM, started.id))?.newRecords).toBe(1);
    // The frozen review isn't changed by the new record.
    expect((await getRecordReview(db, danaM, started.id))?.pagesTotal).toBe(before!.pagesTotal);

    const refreshed = await startRecordReview(db, danaM, contract, { question: "lumbar pain", refreshFrom: started.id });
    if (refreshed.outcome !== "started") throw new Error(refreshed.outcome);
    const r = await getRecordReview(db, danaM, refreshed.id);
    expect(r).toMatchObject({ refreshedFrom: started.id, newRecords: 0, pagesTotal: before!.pagesTotal + 1 });
    expect(r!.counts.pending).toBe(1);
    const pending = (await listRecordReviewPages(db, danaM, refreshed.id)).filter((p) => p.outcome === "pending");
    expect(pending.map((p) => p.fileId)).toEqual([late]);
    expect((await latestRecordReview(db, danaM, contract))?.id).toBe(refreshed.id);
  });

  it("a record removed mid-run leaves its pages failed with the reason, and the review reads as changed", async () => {
    const matter = SEED.matters.contractDispute;
    const started = await startRecordReview(db, danaM, matter);
    if (started.outcome !== "started") throw new Error(started.outcome);
    expect(await removeRecord(db, danaM, chart)).toBe("ok");
    try {
      const run = await runRecordReview(db, danaM, started.id, analyze, { maxPages: 1 });
      expect(run.review?.removedRecords).toBe(1);
      const first = (await listRecordReviewPages(db, danaM, started.id)).find((p) => p.fileId === chart && p.outcome !== "pending");
      expect(first).toMatchObject({ outcome: "failed", failure: "The record was removed during the review." });
    } finally {
      await restoreRecord(db, danaM, chart);
    }
  });

  it("a refresh reads a page again when its text was corrected since, and keeps the rest", async () => {
    const first = await startRecordReview(db, danaM, ridgeway, {});
    if (first.outcome !== "started") throw new Error(first.outcome);
    await runRecordReview(db, danaM, first.id, analyze);
    const pages = await listRecordReviewPages(db, danaM, first.id);
    expect(pages.every((p) => p.outcome !== "pending")).toBe(true);
    const target = pages.find((p) => p.outcome === "analyzed")!;
    const row = await pg.query<{ text: string; rev: number }>("select text, text_revision as rev from public.evidence_pages where id = $1", [target.pageId]);
    expect(await correctRecordPageText(db, danaM, { pageId: target.pageId, revision: row.rows[0]!.rev, text: `${row.rows[0]!.text} (corrected)`, reason: "Misread digit" })).toBe("saved");
    const again = await startRecordReview(db, danaM, ridgeway, { refreshFrom: first.id });
    if (again.outcome !== "started") throw new Error(again.outcome);
    const pending = (await listRecordReviewPages(db, danaM, again.id)).filter((p) => p.outcome === "pending");
    expect(pending.map((p) => p.pageId)).toEqual([target.pageId]);
  });

  it("a review can't be marked finished with a page pending, and a run that finds nothing left finishes it", async () => {
    const latest = (await latestRecordReview(db, danaM, ridgeway))!;
    expect(latest.counts.pending).toBe(1);
    await expect(pg.query("update public.record_reviews set status = 'finished', finished_at = now() where id = $1", [latest.id])).rejects.toMatchObject({ code: "23514" });
    // As two runs deciding the last pages at once leave it: every page decided, the review still running.
    await pg.query("alter table public.record_review_pages disable trigger user");
    await pg.query("update public.record_review_pages set outcome = 'analyzed', decided_at = now() where review_id = $1 and outcome = 'pending'", [latest.id]);
    await pg.query("alter table public.record_review_pages enable trigger user");
    expect((await getRecordReview(db, danaM, latest.id))?.status).toBe("running");
    expect((await runRecordReview(db, danaM, latest.id, analyze)).review?.status).toBe("finished");
  });

  it("a record that wasn't ready when the review started keeps it from covering every page", async () => {
    expect((await matterRecordScope(db, danaM, ridgeway))?.review?.covers).toBe(true);
    const waiting = await fileRecord(db, danaM, ridgeway, { name: "Still reading.pdf", sha256: "e".repeat(64), bytes: 100 });
    if (waiting.outcome !== "filed") throw new Error(waiting.outcome);
    const next = await startRecordReview(db, danaM, ridgeway, {});
    if (next.outcome !== "started") throw new Error(next.outcome);
    await runRecordReview(db, danaM, next.id, analyze);
    expect(await getRecordReview(db, danaM, next.id)).toMatchObject({ status: "finished", recordsNotReady: 1 });
    expect((await matterRecordScope(db, danaM, ridgeway))?.review?.covers).toBe(false);
  });
});
