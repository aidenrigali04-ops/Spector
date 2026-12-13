import { beforeAll, describe, expect, it } from "vitest";
import {
  claimRecordProcessing,
  failRecordProcessing,
  fileRecord,
  finishRecordProcessing,
  getRecord,
  highestRecordPage,
  knownRecordPages,
  SEED,
  writeRecordPages,
  type SpectorDb,
} from "../src";
import { createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Track D, slice 1: what ingestion asks the database. A record is claimed once and resumed after a crash, the
 * last page written says where to resume, and pages already on the matter are found by their image hash.
 */
const { dana } = SEED.people;
const danaM = { userId: dana, firmId: SEED.firmId };
const ridgeway = SEED.matters.ridgewayAcquisition;
const lease = SEED.matters.leaseRenewal;

let pg: TestPg;
let db: SpectorDb;
let first: string;
let second: string;

const file = async (matter: string, c: string, name: string) => {
  const r = await fileRecord(db, danaM, matter, { name, sha256: c.repeat(64), bytes: 100 });
  if (r.outcome !== "filed") throw new Error(r.outcome);
  return r.id;
};

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  first = await file(ridgeway, "1", "ER records.pdf");
  second = await file(ridgeway, "2", "Ortho records.pdf");
}, 120_000);

describe("claiming a record", () => {
  it("claims a queued record, resumes one already processing, and refuses one that is ready or removed", async () => {
    expect(await claimRecordProcessing(db, first)).toMatchObject({ id: first, matterId: ridgeway, sha256: "1".repeat(64) });
    expect(await claimRecordProcessing(db, first)).toMatchObject({ id: first }); // resumed after a crash
    await pg.query("update public.evidence_files set status = 'ready' where id = $1", [first]);
    expect(await claimRecordProcessing(db, first)).toBeNull();
    await pg.query("update public.evidence_files set removed_at = now() where id = $1", [second]);
    expect(await claimRecordProcessing(db, second)).toBeNull();
    expect(await claimRecordProcessing(db, "0badc0de-0000-4000-8000-000000000000")).toBeNull();
  });
});

describe("resuming and finding duplicates", () => {
  it("says the last page written, and finds pages on the same matter by image hash only", async () => {
    expect(await highestRecordPage(db, first)).toBe(0);
    await writeRecordPages(db, first, [
      { pageNo: 1, text: "Emergency department note, 03/10/2025, neck pain after collision.", textSource: "layer", quality: "ok", imageHash: "aaaaaaaaaaaaaaaa" },
      { pageNo: 2, text: "Discharge instructions.", textSource: "layer", quality: "ok", imageHash: "bbbbbbbbbbbbbbbb" },
    ]);
    expect(await highestRecordPage(db, first)).toBe(2);

    const otherMatter = await file(lease, "3", "Lease file.pdf");
    await claimRecordProcessing(db, otherMatter);
    await writeRecordPages(db, otherMatter, [
      { pageNo: 1, text: "Same hash, other matter.", textSource: "layer", quality: "ok", imageHash: "aaaaaaaaaaaaaaaa" },
    ]);

    const known = await knownRecordPages(db, ridgeway, ["aaaaaaaaaaaaaaaa", "cccccccccccccccc"]);
    expect(known).toEqual([
      expect.objectContaining({ fileId: first, fileName: "ER records.pdf", pageNo: 1, imageHash: "aaaaaaaaaaaaaaaa" }),
    ]);
    expect(await knownRecordPages(db, ridgeway, [])).toEqual([]);
  });
});

describe("finishing and failing", () => {
  it("a late failure never turns a ready record into a failed one", async () => {
    const done = await file(ridgeway, "4", "Pharmacy records.pdf");
    await claimRecordProcessing(db, done);
    await finishRecordProcessing(db, done);
    await failRecordProcessing(db, done, "A second run lost a race.");
    expect(await getRecord(db, danaM, done)).toMatchObject({ status: "ready", failure: null });
  });
});
