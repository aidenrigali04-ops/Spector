import { beforeAll, describe, expect, it } from "vitest";
import {
  claimRecordProcessing,
  fileRecord,
  finishRecordProcessing,
  getRecord,
  listRecordPages,
  listRecords,
  RECORD_TYPES,
  removeRecord,
  searchRecords,
  SEED,
  startRecordProcessing,
  WORD_TYPE,
  writeRecordPages,
  type RecordType,
  type SpectorDb,
} from "../src";
import { pgCode, pgConstraint } from "../src/repo/errors";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Firm setup slice 5: a record can be a Word file, a photo or a scan, beside a PDF. Whatever it is, it's kept as it came,
 * once on a matter, behind the matter's wall.
 */
const danaM = { userId: SEED.people.dana, firmId: SEED.firmId };
const priyaM = { userId: SEED.people.priya, firmId: SEED.firmId };
const contract = SEED.matters.contractDispute; // open to the firm
const ridgeway = SEED.matters.ridgewayAcquisition; // walled: Dana and Sam

let pg: TestPg;
let db: SpectorDb;
let made = 0;

const sha = () => (++made).toString(16).padStart(64, "0");

async function file(matter: string, name: string, type?: RecordType, sha256 = sha()): Promise<string> {
  const r = await fileRecord(db, danaM, matter, { name, sha256, bytes: 100, ...(type ? { type } : {}) });
  if (r.outcome !== "filed") throw new Error(r.outcome);
  return r.id;
}

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 120_000);

describe("the kinds of files a record can be", () => {
  it("files each in its own place, as what it is", async () => {
    const at = { "application/pdf": "pdf", [WORD_TYPE]: "docx", "image/jpeg": "jpg", "image/png": "png", "image/tiff": "tif" };
    for (const type of RECORD_TYPES) {
      const id = await file(contract, `A record of ${at[type]}`, type);
      expect(await getRecord(db, danaM, id)).toMatchObject({ type, storagePath: `${SEED.firmId}/${contract}/${id}.${at[type]}`, status: "queued" });
    }
    const unsaid = await file(contract, "Said nothing of its kind");
    expect((await getRecord(db, danaM, unsaid))?.type).toBe("application/pdf");
    expect((await listRecords(db, danaM, contract)).map((r) => r.type)).toEqual(expect.arrayContaining([...RECORD_TYPES]));
  });

  it("refuses any other kind, from the code and from the database", async () => {
    expect(await fileRecord(db, danaM, contract, { name: "Page", sha256: sha(), bytes: 100, type: "text/html" as RecordType })).toEqual({ outcome: "invalid" });
    await expect(
      asUser(pg, danaM.userId, (q) =>
        q.query("insert into public.evidence_files (matter_id, name, sha256, bytes, content_type, storage_path) values ($1, 'Page', $2, 100, 'text/html', '')", [contract, sha()]),
      ),
    ).rejects.toSatisfy((err) => pgCode(err) === "23514" && pgConstraint(err) === "evidence_files_content_type_check");
  });

  it("never lets a record become another kind of file", async () => {
    const id = await file(contract, "Retainer.docx", WORD_TYPE);
    await expect(
      asUser(pg, danaM.userId, (q) => q.query("update public.evidence_files set content_type = 'application/pdf' where id = $1", [id])),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("takes the same file once on a matter, whatever it's said to be", async () => {
    const same = sha();
    const id = await file(contract, "Lease.docx", WORD_TYPE, same);
    for (const type of [WORD_TYPE, "application/pdf"] as const)
      expect(await fileRecord(db, danaM, contract, { name: "Lease again", sha256: same, bytes: 100, type })).toEqual({ outcome: "duplicate", existingId: id });
    await removeRecord(db, danaM, id);
    expect(await fileRecord(db, danaM, contract, { name: "Lease again.docx", sha256: same, bytes: 100, type: WORD_TYPE })).toMatchObject({ outcome: "filed" });
  });

  it("tells whoever reads it what it is", async () => {
    const id = await file(contract, "Fence.jpg", "image/jpeg");
    expect(await startRecordProcessing(db, id)).toMatchObject({ id, type: "image/jpeg" });
    expect(await claimRecordProcessing(db, id)).toMatchObject({ id, type: "image/jpeg", storagePath: expect.stringMatching(/\.jpg$/) });
  });
});

describe("a Word file's pages", () => {
  it("have words, no image, and are found by what they say, behind the wall", async () => {
    const id = await file(ridgeway, "Side letter.docx", WORD_TYPE);
    await claimRecordProcessing(db, id);
    await writeRecordPages(db, id, [
      { pageNo: 1, text: "Section 1.01 The Seller keeps the quarry road.", textSource: "layer", quality: "ok" },
      { pageNo: 2, text: "See the plan. [Picture]", textSource: "layer", quality: "ok", qualityReason: "Has a picture that isn't shown here." },
    ]);
    await finishRecordProcessing(db, id);
    expect(await getRecord(db, danaM, id)).toMatchObject({ status: "ready", pageCount: 2, pagesText: 2, pagesOcr: 0, pagesFlagged: 0 });
    // A page that was read may still say something of itself.
    expect((await listRecordPages(db, danaM, id)).map((p) => [p.imagePath, p.quality, p.qualityReason])).toEqual([
      [null, "ok", null],
      [null, "ok", "Has a picture that isn't shown here."],
    ]);
    expect((await searchRecords(db, danaM, "quarry road")).records.map((r) => r.name)).toEqual(["Side letter.docx"]);
    expect((await searchRecords(db, priyaM, "quarry road")).records).toEqual([]);
    expect(await getRecord(db, priyaM, id)).toBeNull();
  });

  it("are found by their record's name, whose ending isn't a word of it", async () => {
    const ids: string[] = [];
    for (const [name, type] of [["Plan A.docx", WORD_TYPE], ["Fence.JPE", "image/jpeg"], ["Gate.jfif", "image/jpeg"], ["Survey 3.tif", "image/tiff"], ["Survey 4.TIFF", "image/tiff"], ["Notes on .tif files", "image/png"]] as const) {
      const filed = await fileRecord(db, danaM, contract, { name, sha256: sha(), bytes: 100, type });
      ids.push(filed.outcome === "filed" ? filed.id : filed.outcome);
    }
    const named = async (word: string) =>
      (await pg.query<{ name: string }>("select name from public.evidence_files where id = any ($2) and name_search @@ private.record_query($1, 'typed') order by name", [word, ids])).rows.map((r) => r.name);
    expect(await named("docx")).toEqual([]);
    expect(await named("jpe OR jfif OR tiff")).toEqual([]);
    expect(await named("tif")).toEqual(["Notes on .tif files"]);
    expect(await named("survey 4")).toEqual(["Survey 4.TIFF"]);
    expect(await named("fence OR gate")).toEqual(["Fence.JPE", "Gate.jfif"]);
  });
});

describe("before the migration has run", () => {
  it("says a Word file can't be added yet, and still takes a PDF", async () => {
    await pg.exec(`alter table public.evidence_files drop constraint evidence_files_content_type_check;
      alter table public.evidence_files add constraint evidence_files_content_type_check check (content_type = 'application/pdf') not valid;`);
    expect(await fileRecord(db, danaM, contract, { name: "Early.docx", sha256: sha(), bytes: 100, type: WORD_TYPE })).toEqual({ outcome: "not_yet" });
    // The hosted driver has the constraint's name under another one. On real Postgres that's the driver here already.
    const hosted: SpectorDb = Object.assign(Object.create(db) as SpectorDb, {
      asMember: ((user, work) =>
        db.asMember(user, work).catch(({ constraint, constraint_name = constraint, ...err }: Error & { constraint?: string; constraint_name?: string }) => {
          throw Object.assign(new Error("refused"), err, { constraint_name });
        })) as SpectorDb["asMember"],
    });
    expect(await fileRecord(hosted, danaM, contract, { name: "Early.docx", sha256: sha(), bytes: 100, type: WORD_TYPE })).toEqual({ outcome: "not_yet" });
    expect(await fileRecord(db, danaM, contract, { name: "Early.pdf", sha256: sha(), bytes: 100 })).toMatchObject({ outcome: "filed" });
    // A matter that can't be reached is still only that.
    expect(await fileRecord(db, priyaM, ridgeway, { name: "Early.docx", sha256: sha(), bytes: 100, type: WORD_TYPE })).toEqual({ outcome: "not_allowed" });
  });
});
