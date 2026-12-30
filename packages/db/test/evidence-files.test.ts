import { beforeAll, describe, expect, it } from "vitest";
import {
  deleteRecordForClosure,
  failRecordProcessing,
  fileRecord,
  finishRecordProcessing,
  getRecord,
  listRecordPages,
  recordPageText,
  listRecords,
  removeRecord,
  restoreRecord,
  SEED,
  startRecordProcessing,
  updateRecordDetails,
  writeRecordPages,
  type SpectorDb,
} from "../src";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Track D, slice 1: a matter's records. A record follows its matter's wall (Priya is walled off from Ridgeway),
 * its original never changes, only the server writes pages and processing results, the same file can't be filed
 * twice on one matter, and every upload, removal, restore, detail change and deletion leaves an audit line.
 */
const { dana, priya } = SEED.people;
const firmId = SEED.firmId;
const danaM = { userId: dana, firmId };
const priyaM = { userId: priya, firmId };
const ridgeway = SEED.matters.ridgewayAcquisition;
const lease = SEED.matters.leaseRenewal;
const MISSING = "0badc0de-0000-4000-8000-000000000000";
const sha = (c: string) => c.repeat(64);

let pg: TestPg;
let db: SpectorDb;
let recordId: string;

const auditActions = async (target: string) =>
  (
    await pg.query<{ action: string }>(
      "select action from public.audit_events where target_type = 'evidence_file' and target_id = $1 order by id",
      [target],
    )
  ).rows.map((r) => r.action);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  const filed = await fileRecord(db, danaM, ridgeway, { name: "Valley Ortho records.pdf", sha256: sha("a"), bytes: 1_200_000 });
  if (filed.outcome !== "filed") throw new Error(filed.outcome);
  recordId = filed.id;
}, 120_000);

describe("filing a record", () => {
  it("files on the matter, queued, with a storage path the database chose", async () => {
    const r = await getRecord(db, danaM, recordId);
    expect(r).toMatchObject({
      id: recordId,
      matterId: ridgeway,
      name: "Valley Ortho records.pdf",
      status: "queued",
      kind: "unknown",
      bytes: 1_200_000,
      uploadedById: dana,
      removedAt: null,
    });
    expect(r!.storagePath).toBe(`${firmId}/${ridgeway}/${recordId}.pdf`);
    expect(await auditActions(recordId)).toEqual(["evidence.uploaded"]);
  });

  it("refuses the same file twice on one matter, naming the first, and allows it on another matter", async () => {
    expect(await fileRecord(db, danaM, ridgeway, { name: "copy.pdf", sha256: sha("a"), bytes: 1_200_000 })).toEqual({
      outcome: "duplicate",
      existingId: recordId,
    });
    const other = await fileRecord(db, danaM, lease, { name: "copy.pdf", sha256: sha("a"), bytes: 1_200_000 });
    expect(other.outcome).toBe("filed");
  });

  it("refuses bad input before the database sees it", async () => {
    expect((await fileRecord(db, danaM, ridgeway, { name: "x.pdf", sha256: "nothex", bytes: 10 })).outcome).toBe("invalid");
    expect((await fileRecord(db, danaM, ridgeway, { name: " ", sha256: sha("b"), bytes: 10 })).outcome).toBe("invalid");
    expect((await fileRecord(db, danaM, ridgeway, { name: "x.pdf", sha256: sha("b"), bytes: 0 })).outcome).toBe("invalid");
    expect((await fileRecord(db, danaM, ridgeway, { name: "x.pdf", sha256: sha("b"), bytes: 300_000_000 })).outcome).toBe("invalid");
  });
});

describe("records behind the wall", () => {
  it("Priya can't list, read, file, change, remove or restore a Ridgeway record, the same as for a missing matter", async () => {
    expect(await listRecords(db, priyaM, ridgeway)).toEqual([]);
    expect(await listRecords(db, priyaM, MISSING)).toEqual([]);
    expect(await getRecord(db, priyaM, recordId)).toBeNull();
    expect((await fileRecord(db, priyaM, ridgeway, { name: "x.pdf", sha256: sha("c"), bytes: 10 })).outcome).toBe("not_allowed");
    expect((await fileRecord(db, priyaM, MISSING, { name: "x.pdf", sha256: sha("c"), bytes: 10 })).outcome).toBe("not_allowed");
    expect(await updateRecordDetails(db, priyaM, recordId, { name: "mine.pdf" })).toBe("not_allowed");
    expect(await removeRecord(db, priyaM, recordId)).toBe("not_allowed");
    expect(await restoreRecord(db, priyaM, recordId)).toBe("not_allowed");
    expect(await listRecordPages(db, priyaM, recordId)).toEqual([]);
  });

  it("with row-level security, a walled matter's records and pages are zero rows", async () => {
    const files = await asUser(pg, priya, (tx) => tx.query("select * from public.evidence_files where matter_id = $1", [ridgeway]));
    const pages = await asUser(pg, priya, (tx) => tx.query("select * from public.evidence_pages where matter_id = $1", [ridgeway]));
    expect(files.rows).toHaveLength(0);
    expect(pages.rows).toHaveLength(0);
  });
});

describe("the original never changes, and only the server records processing", () => {
  it("a member can't change the hash, size, path or status, or hard-delete", async () => {
    for (const set of [`sha256 = '${sha("d")}'`, "bytes = 5", "storage_path = 'elsewhere.pdf'", "status = 'ready'", "page_count = 3"]) {
      await expect(
        asUser(pg, dana, (tx) => tx.query(`update public.evidence_files set ${set} where id = $1`, [recordId])),
      ).rejects.toThrow();
    }
    await expect(asUser(pg, dana, (tx) => tx.query("delete from public.evidence_files where id = $1", [recordId]))).rejects.toThrow();
    expect((await getRecord(db, danaM, recordId))!.status).toBe("queued");
  });

  it("a member can't write a page", async () => {
    await expect(
      asUser(pg, dana, (tx) =>
        tx.query(
          "insert into public.evidence_pages (file_id, workspace_id, matter_id, page_no, text, text_source, quality) values ($1, $2, $3, 1, 'x', 'layer', 'ok')",
          [recordId, firmId, ridgeway],
        ),
      ),
    ).rejects.toThrow();
  });

  it("the server processes a record: pages are written once, and the summary counts them", async () => {
    const started = await startRecordProcessing(db, recordId);
    expect(started).toMatchObject({ id: recordId, sha256: sha("a"), storagePath: `${firmId}/${ridgeway}/${recordId}.pdf` });
    expect(await startRecordProcessing(db, recordId)).toBeNull(); // already processing

    await writeRecordPages(db, recordId, [
      { pageNo: 1, text: "VALLEY ORTHOPEDICS visit note 03/12/2025", textSource: "layer", quality: "ok", imageHash: "00ff00ff00ff00ff" },
      { pageNo: 2, text: "Lumbar strain, follow up 2 weeks", textSource: "ocr", quality: "ok", imageHash: "0f0f0f0f0f0f0f0f" },
      { pageNo: 3, text: "", textSource: "none", quality: "unreadable", qualityReason: "Image only; too faint to read" },
      { pageNo: 4, text: "VALLEY ORTHOPEDICS visit note 03/12/2025", textSource: "layer", quality: "duplicate", qualityReason: "Same as page 1", duplicateOfPage: 1, imageHash: "00ff00ff00ff00ff" },
    ]);
    await finishRecordProcessing(db, recordId);

    const r = await getRecord(db, danaM, recordId);
    expect(r).toMatchObject({ status: "ready", pageCount: 4, pagesText: 1, pagesOcr: 1, pagesFlagged: 2 });
    expect(r!.processedAt).not.toBeNull();

    const pages = await listRecordPages(db, danaM, recordId);
    expect(pages.map((p) => [p.pageNo, p.quality, p.textSource])).toEqual([
      [1, "ok", "layer"],
      [2, "ok", "ocr"],
      [3, "unreadable", "none"],
      [4, "duplicate", "layer"],
    ]);
    expect(pages[3]!.duplicateOfPageNo).toBe(1);
    expect(pages[2]!.qualityReason).toBe("Image only; too faint to read");

    // One of them by itself, for whoever can read the record.
    expect(await recordPageText(db, danaM, recordId, 2)).toEqual({ id: pages[1]!.id, text: "Lumbar strain, follow up 2 weeks", textSource: "ocr", printedPage: null });
    expect(await recordPageText(db, danaM, recordId, 9)).toBeNull();
    expect(await recordPageText(db, priyaM, recordId, 2)).toBeNull();

    // Written once: even the server can't change a page.
    await expect(pg.query("update public.evidence_pages set text = 'changed' where file_id = $1 and page_no = 1", [recordId])).rejects.toThrow();
  });

  it("an ok page must have text, and a flagged page must say why", async () => {
    const other = await fileRecord(db, danaM, ridgeway, { name: "Bills.pdf", sha256: sha("e"), bytes: 900 });
    if (other.outcome !== "filed") throw new Error(other.outcome);
    await startRecordProcessing(db, other.id);
    await expect(writeRecordPages(db, other.id, [{ pageNo: 1, text: "  ", textSource: "layer", quality: "ok" }])).rejects.toThrow();
    await expect(writeRecordPages(db, other.id, [{ pageNo: 1, text: "", textSource: "none", quality: "blank" }])).rejects.toThrow();
    await failRecordProcessing(db, other.id, "The file is not a readable PDF");
    expect(await getRecord(db, danaM, other.id)).toMatchObject({ status: "failed", failure: "The file is not a readable PDF" });
  });
});

describe("details, removal and restore", () => {
  it("a member corrects the name, kind and dates, and the change is audited", async () => {
    expect(
      await updateRecordDetails(db, danaM, recordId, { name: "Valley Ortho visit notes.pdf", kind: "clinical", receivedOn: "2025-04-02" }),
    ).toBe("ok");
    expect(await getRecord(db, danaM, recordId)).toMatchObject({
      name: "Valley Ortho visit notes.pdf",
      kind: "clinical",
      receivedOn: "2025-04-02",
      documentDate: null,
      updatedById: dana,
    });
    expect(await auditActions(recordId)).toContain("evidence.details_changed");
  });

  it("removes and restores, each audited; a removed record lets the same file be filed again", async () => {
    expect(await removeRecord(db, danaM, recordId)).toBe("ok");
    expect((await getRecord(db, danaM, recordId))!.removedAt).not.toBeNull();
    expect(await recordPageText(db, danaM, recordId, 2)).toBeNull();
    const again = await fileRecord(db, danaM, ridgeway, { name: "again.pdf", sha256: sha("a"), bytes: 1_200_000 });
    expect(again.outcome).toBe("filed");
    if (again.outcome === "filed") await deleteRecordForClosure(db, again.id);
    expect(await restoreRecord(db, danaM, recordId)).toBe("ok");
    expect((await getRecord(db, danaM, recordId))!.removedAt).toBeNull();
    const actions = await auditActions(recordId);
    expect(actions).toContain("evidence.removed");
    expect(actions).toContain("evidence.restored");
  });

  it("a record removed more than 30 days ago can't be restored", async () => {
    expect(await removeRecord(db, danaM, recordId)).toBe("ok");
    await pg.exec("alter table public.evidence_files disable trigger evidence_files_check");
    await pg.query("update public.evidence_files set removed_at = now() - interval '31 days' where id = $1", [recordId]);
    await pg.exec("alter table public.evidence_files enable trigger evidence_files_check");
    expect(await restoreRecord(db, danaM, recordId)).toBe("not_allowed");
  });

  it("closing a matter hard-deletes a record and its pages, returns its storage paths, and audits it", async () => {
    const paths = await deleteRecordForClosure(db, recordId);
    expect(paths).toEqual([`${firmId}/${ridgeway}/${recordId}.pdf`]);
    expect((await pg.query("select 1 from public.evidence_pages where file_id = $1", [recordId])).rows).toHaveLength(0);
    expect(await auditActions(recordId)).toContain("evidence.deleted");
  });

  it("nothing new is filed on a deleted matter", async () => {
    await pg.query("update public.matters set deleted_at = now() where id = $1", [lease]);
    expect((await fileRecord(db, danaM, lease, { name: "late.pdf", sha256: sha("f"), bytes: 10 })).outcome).toBe("not_allowed");
  });
});
