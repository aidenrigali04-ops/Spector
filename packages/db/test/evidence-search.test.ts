import { beforeAll, describe, expect, it } from "vitest";
import {
  claimRecordProcessing,
  fileRecord,
  finishRecordProcessing,
  getRecordPage,
  removeRecord,
  searchRecordPages,
  SEED,
  writeRecordPages,
  type SpectorDb,
} from "../src";
import { createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Track D, slice 2: the matter chat finds record pages by their words. Only pages someone could rely on are found
 * (read or flagged for review, on a ready record that isn't removed), and a walled matter's pages never are.
 */
const { dana, priya } = SEED.people;
const danaM = { userId: dana, firmId: SEED.firmId };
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

let er: string;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  er = await readyRecord(contract, "1", "ER records.pdf", [
    { pageNo: 1, text: "Emergency department note 03/03/2026. Lumbar strain after a rear-end collision.", textSource: "layer", quality: "ok" },
    { pageNo: 2, text: "Follow-up: lumbar pain improving with physical therapy.", textSource: "ocr", quality: "low_confidence", qualityReason: "Some words are illegible" },
    { pageNo: 3, text: "", textSource: "none", quality: "unreadable", qualityReason: "Too faint" },
  ]);
  await readyRecord(ridgeway, "2", "Diligence summary.pdf", [
    { pageNo: 1, text: "Seller's lumbar injury claim summary.", textSource: "layer", quality: "ok" },
  ]);
}, 120_000);

describe("searching a matter's record pages", () => {
  it("finds pages by their words, best first, with the whole page text for exact offsets", async () => {
    const hits = await searchRecordPages(db, danaM, contract, "rear-end collision lumbar");
    expect(hits.map((h) => [h.fileName, h.pageNo])).toEqual([
      ["ER records.pdf", 1],
      ["ER records.pdf", 2],
    ]);
    expect(hits[0]).toMatchObject({ fileId: er, quality: "ok", text: expect.stringContaining("rear-end collision") });
    expect(await searchRecordPages(db, danaM, contract, "fracture")).toEqual([]);
    expect(await searchRecordPages(db, danaM, contract, "   ")).toEqual([]);
  });

  it("never finds a walled matter's pages for someone outside the wall", async () => {
    expect(await searchRecordPages(db, danaM, ridgeway, "lumbar")).toHaveLength(1);
    expect(await searchRecordPages(db, priyaM, ridgeway, "lumbar")).toEqual([]);
    const page = (await searchRecordPages(db, danaM, ridgeway, "lumbar"))[0]!;
    expect(await getRecordPage(db, priyaM, page.fileId, 1)).toBeNull();
    expect(await getRecordPage(db, danaM, page.fileId, 1)).toMatchObject({ matterId: ridgeway, pageNo: 1 });
  });

  it("stops finding a record once it is removed", async () => {
    const gone = await readyRecord(contract, "3", "Old bill.pdf", [
      { pageNo: 1, text: "Chiropractic invoice for spinal adjustment sessions.", textSource: "layer", quality: "ok" },
    ]);
    expect(await searchRecordPages(db, danaM, contract, "chiropractic")).toHaveLength(1);
    await removeRecord(db, danaM, gone);
    expect(await searchRecordPages(db, danaM, contract, "chiropractic")).toEqual([]);
  });
});
