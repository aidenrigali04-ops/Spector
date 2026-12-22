import { beforeAll, describe, expect, it } from "vitest";
import {
  claimRecordProcessing,
  correctRecordPageText,
  fileRecord,
  finishRecordProcessing,
  passageRepeats,
  pickRecordPassage,
  removeRecord,
  SEED,
  writeRecordPages,
  type SpectorDb,
} from "../src";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Phase D, slice 6: the exact passage. The same sentence stands twice on one page; a member says which one a
 * quote means, and that choice (with the record's name) stays behind the matter's wall.
 */
const { dana, priya } = SEED.people;
const danaM = { userId: dana, firmId: SEED.firmId };
const priyaM = { userId: priya, firmId: SEED.firmId };
const contract = SEED.matters.contractDispute; // open to the firm
const ridgeway = SEED.matters.ridgewayAcquisition; // walled: Dana and Sam

const LINE = "The tenant shall pay rent on the first day of each month.";
// A page header, the sentence, an accented name (decomposed, as some scans give it), the sentence again broken over a line.
const TEXT = `LEASE AGREEMENT  Page 3 of 9\n${LINE}\nSigned by Renée Lefèvre for the landlord.\nThe tenant shall pay rent\non the first day of each month.`;
const FIRST = TEXT.indexOf(LINE);
const SECOND = TEXT.indexOf("The tenant shall pay rent\non");

let pg: TestPg;
let db: SpectorDb;

async function readyRecord(matter: string, c: string, name: string, text: string): Promise<{ fileId: string; pageId: string }> {
  const r = await fileRecord(db, danaM, matter, { name, sha256: c.repeat(64), bytes: 100 });
  if (r.outcome !== "filed") throw new Error(r.outcome);
  await claimRecordProcessing(db, r.id);
  await writeRecordPages(db, r.id, [{ pageNo: 1, text, textSource: "layer", quality: "ok" }]);
  await finishRecordProcessing(db, r.id);
  const p = await pg.query<{ id: string }>(`select id::text as id from public.evidence_pages where file_id = $1`, [r.id]);
  return { fileId: r.id, pageId: p.rows[0]!.id };
}

let open: { fileId: string; pageId: string };
let walled: { fileId: string; pageId: string };

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  open = await readyRecord(contract, "a", "Lease.pdf", TEXT);
  walled = await readyRecord(ridgeway, "b", "Side letter.pdf", TEXT);
}, 180_000);

describe("a quote that stands twice on a page", () => {
  it("is reported with both places and no choice, across the line break", async () => {
    const found = await passageRepeats(db, danaM, [{ fileId: open.fileId, pageNo: 1, start: FIRST, end: FIRST + LINE.length }]);
    const [rep] = found.get(`${open.fileId}:1`) ?? [];
    expect(rep?.places.map((p) => p.start)).toEqual([FIRST, SECOND]);
    expect(rep?.places[1]?.end).toBe(TEXT.length);
    expect(rep?.picked).toBeNull();
  });

  it("reports nothing for words that stand once (the header, the accented name)", async () => {
    const name = "Renée Lefèvre";
    const at = TEXT.indexOf(name);
    const found = await passageRepeats(db, danaM, [
      { fileId: open.fileId, pageNo: 1, start: 0, end: 15 },
      { fileId: open.fileId, pageNo: 1, start: at, end: at + name.length },
    ]);
    expect(found.size).toBe(0);
  });

  it("refuses a place where the quote doesn't stand, and a quote that stands once", async () => {
    expect(await pickRecordPassage(db, danaM, { pageId: open.pageId, revision: 1, quote: LINE, start: FIRST + 1, end: FIRST + LINE.length })).toBe("invalid");
    expect(await pickRecordPassage(db, danaM, { pageId: open.pageId, revision: 1, quote: "LEASE AGREEMENT", start: 0, end: 15 })).toBe("not_repeated");
    expect(await pickRecordPassage(db, danaM, { pageId: open.pageId, revision: 2, quote: LINE, start: FIRST, end: FIRST + LINE.length })).toBe("stale");
  });

  it("keeps a member's choice, the newest deciding, with an audit line that leaves the words out", async () => {
    expect(await pickRecordPassage(db, priyaM, { pageId: open.pageId, revision: 1, quote: LINE, start: FIRST, end: FIRST + LINE.length })).toBe("saved");
    expect(await pickRecordPassage(db, danaM, { pageId: open.pageId, revision: 1, quote: LINE, start: SECOND, end: TEXT.length })).toBe("saved");
    const found = await passageRepeats(db, priyaM, [{ fileId: open.fileId, pageNo: 1, start: FIRST, end: FIRST + LINE.length }]);
    expect(found.get(`${open.fileId}:1`)?.[0]?.picked).toMatchObject({ start: SECOND, end: TEXT.length, byName: expect.stringContaining("Dana") });
    const kept = await pg.query<{ quote: string; matter_id: string }>(`select quote, matter_id::text from public.evidence_spans where page_id = $1 order by picked_at desc, id limit 1`, [open.pageId]);
    expect(kept.rows[0]?.quote).toBe(TEXT.slice(SECOND));
    expect(kept.rows[0]?.matter_id).toBe(contract);
    const audit = await pg.query<{ summary: string; n: number }>(`select summary from public.audit_events where action = 'evidence.passage_chosen'`);
    expect(audit.rows).toHaveLength(2);
    expect(audit.rows.every((a) => a.summary.includes("Lease.pdf") && !a.summary.includes("tenant"))).toBe(true);
  });

  it("never changes a choice, and takes none from a member directly", async () => {
    await expect(pg.query(`update public.evidence_spans set span_start = 1 where page_id = $1`, [open.pageId])).rejects.toMatchObject({ code: "23514" });
    await expect(
      asUser(pg, dana, (tx) =>
        tx.query(`insert into public.evidence_spans (page_id, workspace_id, matter_id, file_id, page_no, revision, span_start, span_end, quote, picked_by)
                  select id, workspace_id, matter_id, file_id, page_no, 1, 0, 5, 'LEASE', $2 from public.evidence_pages where id = $1`, [open.pageId, dana]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("the wall", () => {
  it("hides the passage, its choice and the record's name from a member outside the matter", async () => {
    expect(await pickRecordPassage(db, danaM, { pageId: walled.pageId, revision: 1, quote: LINE, start: FIRST, end: FIRST + LINE.length })).toBe("saved");
    // Priya is outside Ridgeway: no pick, no repeats, no rows.
    expect(await pickRecordPassage(db, priyaM, { pageId: walled.pageId, revision: 1, quote: LINE, start: FIRST, end: FIRST + LINE.length })).toBe("not_allowed");
    expect((await passageRepeats(db, priyaM, [{ fileId: walled.fileId, pageNo: 1, start: FIRST, end: FIRST + LINE.length }])).size).toBe(0);
    const rows = await asUser(pg, priya, (tx) => tx.query<{ quote: string }>(`select quote from public.evidence_spans where page_id = $1`, [walled.pageId]));
    expect(rows.rows).toHaveLength(0);
    const names = await asUser(pg, priya, (tx) => tx.query(`select name from public.evidence_files where id = $1`, [walled.fileId]));
    expect(names.rows).toHaveLength(0);
    const mine = await asUser(pg, dana, (tx) => tx.query(`select quote from public.evidence_spans where page_id = $1`, [walled.pageId]));
    expect(mine.rows).toHaveLength(1);
  });
});

describe("a later reading, and a removed record", () => {
  it("starts a corrected page with no choice", async () => {
    const r = await correctRecordPageText(db, danaM, { pageId: open.pageId, revision: 1, text: `${TEXT}\n${LINE}`, reason: "Missed the last line" });
    expect(r).toBe("saved");
    const found = await passageRepeats(db, danaM, [{ fileId: open.fileId, pageNo: 1, start: FIRST, end: FIRST + LINE.length }]);
    const rep = found.get(`${open.fileId}:1`)?.[0];
    expect(rep?.revision).toBe(2);
    expect(rep?.places).toHaveLength(3);
    expect(rep?.picked).toBeNull();
    expect(await pickRecordPassage(db, danaM, { pageId: open.pageId, revision: 1, quote: LINE, start: FIRST, end: FIRST + LINE.length })).toBe("stale");
  });

  it("answers a removed record's page as it answers a missing one", async () => {
    await removeRecord(db, danaM, open.fileId);
    expect(await pickRecordPassage(db, danaM, { pageId: open.pageId, revision: 2, quote: LINE, start: FIRST, end: FIRST + LINE.length })).toBe("not_allowed");
    expect((await passageRepeats(db, danaM, [{ fileId: open.fileId, pageNo: 1, start: FIRST, end: FIRST + LINE.length }])).size).toBe(0);
  });
});
