import { recordScopeLine } from "@spector/core";
import { beforeAll, describe, expect, it } from "vitest";
import {
  addFact,
  claimRecordProcessing,
  correctFact,
  correctRecordPageText,
  fileRecord,
  finishRecordProcessing,
  getRecord,
  getRecordReview,
  latestRecordReview,
  listFacts,
  listFactVersions,
  listRecordPages,
  listRecordReviewPages,
  listRecords,
  matterRecordScope,
  pageReadings,
  passageRepeats,
  pickRecordPassage,
  runRecordReview,
  searchRecordPages,
  SEED,
  startRecordReview,
  writeRecordPages,
  type SpectorDb,
} from "../src";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Track D's release tests (slice 8): the review-focus cases of docs/phases/d-defensible-core.md that the database
 * decides. Each is also covered where it was built; they are gathered here so one file says whether the track's
 * promises still hold. The corrected fact's status and the doubtful scan are decided in the app
 * (`apps/web/src/lib/d-acceptance.test.ts`).
 */
const { dana, sam, priya } = SEED.people;
const danaM = { userId: dana, firmId: SEED.firmId };
const samM = { userId: sam, firmId: SEED.firmId };
const priyaM = { userId: priya, firmId: SEED.firmId };
const ridgeway = SEED.matters.ridgewayAcquisition; // walled: Dana and Sam

const PAGE_7 = "Visit 01/10/2026, before the collision: patient reports lumbar pain for two weeks. Patient reports lumbar pain for two weeks.";
const EIGHT = Array.from({ length: 8 }, (_, i) => ({
  pageNo: i + 1,
  text: i === 6 ? PAGE_7 : `Visit ${i + 1} after the collision of 03/03/2026: lumbar pain, improving.`,
  textSource: "layer" as const,
  quality: "ok" as const,
}));

let pg: TestPg;
let db: SpectorDb;
let fileId = "";
let page7 = "";
let reviewId = "";
let factId = "";

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  const r = await fileRecord(db, danaM, ridgeway, { name: "Seller injury chart.pdf", sha256: "d".repeat(64), bytes: 100 });
  if (r.outcome !== "filed") throw new Error(r.outcome);
  fileId = r.id;
  await claimRecordProcessing(db, fileId);
  await writeRecordPages(db, fileId, EIGHT);
  await finishRecordProcessing(db, fileId);
  page7 = (await listRecordPages(db, danaM, fileId)).find((p) => p.pageNo === 7)!.id;
  expect(await addFact(db, danaM, ridgeway, { kind: "key_date", label: "First treatment", value: "March 12, 2026", classification: "client_reported" })).toBe("ok");
  factId = (await listFacts(db, danaM, ridgeway)).find((f) => f.label === "First treatment")!.id;
}, 180_000);

describe("3. Page 7 of 8", () => {
  it("a focused search says it is one, and a full review accounts for page 7 with every other page", async () => {
    const hits = await searchRecordPages(db, danaM, ridgeway, "lumbar pain", 6);
    const before = await matterRecordScope(db, danaM, ridgeway);
    expect(before).toMatchObject({ pages: 8, review: null });
    // The search really is focused: it returns some of the eight pages, never all of them.
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThan(8);
    expect(recordScopeLine({ quoted: hits.length, pages: before!.pages, review: before!.review })).toBe(
      `Focused search: quoted ${hits.length} pages of 8 readable on this matter. Not a full review of the records.`,
    );

    const started = await startRecordReview(db, danaM, ridgeway);
    if (started.outcome !== "started") throw new Error(started.outcome);
    reviewId = started.id;
    await runRecordReview(db, danaM, reviewId, () => ({ matched: null }));
    const review = (await getRecordReview(db, danaM, reviewId))!;
    expect(review.status).toBe("finished");
    expect(review.counts).toMatchObject({ pending: 0, failed: 0 });
    const pages = await listRecordReviewPages(db, danaM, reviewId);
    expect(pages.map((p) => p.pageNo)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(pages.find((p) => p.pageNo === 7)?.outcome).toBe("analyzed");
    // The scope an answer would now carry, read from the matter as Sam: the same search, with the review said.
    const after = (await matterRecordScope(db, samM, ridgeway))!;
    expect(after.review?.covers).toBe(true);
    expect(recordScopeLine({ quoted: hits.length, pages: after.pages, review: after.review })).toContain("A full review of every page has also finished.");
  });
});

describe("4. Walls", () => {
  // A passage whose words stand twice on page 7, so a lookup of repeats has something to find.
  const REPEAT = "atient reports lumbar pain for two weeks.";
  const at = PAGE_7.indexOf(REPEAT);
  const asked = [{ fileId: "", pageNo: 7, start: at, end: at + REPEAT.length }];

  it("the same questions, asked inside the wall, have answers", async () => {
    asked[0]!.fileId = fileId;
    expect((await getRecord(db, samM, fileId))?.name).toBe("Seller injury chart.pdf");
    expect((await searchRecordPages(db, samM, ridgeway, "lumbar pain")).length).toBeGreaterThan(0);
    expect((await pageReadings(db, samM, [{ fileId, pageNo: 7 }])).size).toBe(1);
    expect((await passageRepeats(db, samM, asked)).get(`${fileId}:7`)?.[0]?.places).toHaveLength(2);
    expect((await latestRecordReview(db, samM, ridgeway))?.id).toBe(reviewId);
    expect((await listFacts(db, samM, ridgeway)).length).toBeGreaterThan(0);
  });

  it("a walled colleague gets nothing from a copied link, a search, a count, a review or a fact", async () => {
    expect(await getRecord(db, priyaM, fileId)).toBeNull(); // the copied link's record
    expect(await listRecordPages(db, priyaM, fileId)).toEqual([]);
    expect(await listRecords(db, priyaM, ridgeway)).toEqual([]);
    expect(await searchRecordPages(db, priyaM, ridgeway, "lumbar pain")).toEqual([]); // a search
    expect(await matterRecordScope(db, priyaM, ridgeway)).toBeNull(); // a count
    expect((await pageReadings(db, priyaM, [{ fileId, pageNo: 7 }])).size).toBe(0);
    expect((await passageRepeats(db, priyaM, asked)).size).toBe(0);
    expect(await latestRecordReview(db, priyaM, ridgeway)).toBeNull();
    expect(await getRecordReview(db, priyaM, reviewId)).toBeNull();
    expect(await listRecordReviewPages(db, priyaM, reviewId)).toEqual([]);
    expect(await listFacts(db, priyaM, ridgeway)).toEqual([]);
    expect(await listFactVersions(db, priyaM, ridgeway)).toEqual([]);
    // And she can change nothing there.
    expect(await pickRecordPassage(db, priyaM, { pageId: page7, revision: 1, quote: REPEAT, start: at, end: at + REPEAT.length })).toBe("not_allowed");
    expect(await correctRecordPageText(db, priyaM, { pageId: page7, revision: 1, text: "x", reason: "y" })).toBe("not_allowed");
  });

  it("the tables themselves show her no row and no name", async () => {
    for (const [table, column] of [
      ["evidence_files", "name"],
      ["evidence_pages", "text"],
      ["record_reviews", "id::text"],
      ["record_review_pages", "page_id::text"],
      ["matter_facts", "label"],
      ["fact_versions", "value"],
    ] as const) {
      const seen = await asUser(pg, priya, (tx) => tx.query(`select ${column} from public.${table} where matter_id = $1`, [ridgeway]));
      expect(seen.rows, table).toHaveLength(0);
      const inside = await asUser(pg, sam, (tx) => tx.query(`select ${column} from public.${table} where matter_id = $1`, [ridgeway]));
      expect(inside.rows.length, table).toBeGreaterThan(0);
    }
  });
});

describe("5. Two editors at once", () => {
  it("one correction of a fact wins and the other gets a conflict, with nothing of theirs saved", async () => {
    const opened = (await listFacts(db, danaM, ridgeway)).find((f) => f.id === factId)!.versionId;
    const change = (value: string, who: { userId: string; firmId: string }) =>
      correctFact(db, who, factId, { expectedVersion: opened, kind: "key_date", label: "First treatment", value, reason: "From the chart" });
    // Both sent at once, from the same version: exactly one is saved, whichever the database takes first.
    const results = await Promise.all([change("March 5, 2026", danaM), change("March 6, 2026", samM)]);
    expect([...results].sort()).toEqual(["conflict", "saved"]);
    const won = results[0] === "saved" ? "March 5, 2026" : "March 6, 2026";
    expect((await listFacts(db, samM, ridgeway)).find((f) => f.id === factId)?.value).toBe(won);
    const kept = (await listFactVersions(db, danaM, ridgeway)).filter((v) => v.factId === factId).map((v) => v.value);
    expect(kept.sort()).toEqual(["March 12, 2026", won].sort());
  });

  it("one correction of a page's text wins and the other is told the page changed", async () => {
    const fix = (text: string, who: { userId: string; firmId: string }) => correctRecordPageText(db, who, { pageId: page7, revision: 1, text, reason: "Misread date" });
    const results = await Promise.all([fix(PAGE_7.replace("01/10/2026", "01/18/2026"), samM), fix(PAGE_7.replace("01/10/2026", "01/19/2026"), danaM)]);
    expect([...results].sort()).toEqual(["saved", "stale"]);
    const now = (await listRecordPages(db, danaM, fileId)).find((p) => p.pageNo === 7)!;
    expect(now.textRevision).toBe(2);
    expect(now.text).toContain(results[0] === "saved" ? "01/18/2026" : "01/19/2026");
  });
});
