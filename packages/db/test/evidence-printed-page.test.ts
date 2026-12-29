import { beforeAll, describe, expect, it } from "vitest";
import {
  claimRecordProcessing,
  correctRecordPageText,
  fileRecord,
  finishRecordProcessing,
  keepPrintedPage,
  pageReadings,
  pickRecordPassage,
  readUnreadPage,
  recordPageText,
  searchRecordPages,
  SEED,
  typeInRecordPage,
  writeRecordPages,
  type SpectorDb,
} from "../src";
import { asAnon, asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Case Review: the number printed on a page. It's kept once, by the server, beside a page that otherwise never changes,
 * and only what has the shape of a number gets in: the file it's read from was made by somebody else.
 */
const { dana, sam, priya } = SEED.people;
const danaM = { userId: dana, firmId: SEED.firmId };
const samM = { userId: sam, firmId: SEED.firmId };
const priyaM = { userId: priya, firmId: SEED.firmId };
const contract = SEED.matters.contractDispute; // open to the firm
const ridgeway = SEED.matters.ridgewayAcquisition; // walled: Dana and Sam

const read = (pageNo: number, over: object = {}) => ({ pageNo, text: "Notice was given by the carrier.", textSource: "layer" as const, quality: "ok" as const, ...over });
const unread = (pageNo: number, over: object = {}) => ({ pageNo, text: "", textSource: "none" as const, quality: "unreadable" as const, qualityReason: "Fax too faint", ...over });

let pg: TestPg;
let db: SpectorDb;
let n = 0;

async function record(matter: string, pages: Parameters<typeof writeRecordPages>[2]): Promise<string> {
  n += 1;
  const r = await fileRecord(db, danaM, matter, { name: `Production ${n}.pdf`, sha256: n.toString(16).padStart(64, "0"), bytes: 100 });
  if (r.outcome !== "filed") throw new Error(r.outcome);
  await claimRecordProcessing(db, r.id);
  await writeRecordPages(db, r.id, pages);
  await finishRecordProcessing(db, r.id);
  return r.id;
}
const page = async (fileId: string, pageNo = 1) => (await recordPageText(db, danaM, fileId, pageNo))!;
const raw = async (id: string) => (await pg.query<Record<string, unknown>>("select * from public.evidence_pages where id = $1", [id])).rows[0]!;
const refusal = (p: Promise<unknown>) => p.then(() => "ok", (e: Error & { code?: string }) => ({ code: e.code, message: e.message }));
const NEVER = { code: "23514", message: "a page never changes once written" };

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 120_000);

describe("the number printed on a page", () => {
  it("is kept with the page as it's read, and only when it's a number", async () => {
    const id = await record(contract, [
      read(1, { printedPage: "12" }),
      read(2, { printedPage: "SMITH 000123" }),
      read(3),
      read(4, { printedPage: "<b>9</b>" }),
      read(5, { printedPage: "12\n" }),
      read(6, { printedPage: "\u202e12", unshown: "struck out" }),
      read(7, { printedPage: "13", unshown: "struck out" }),
    ]);
    const kept = await Promise.all([1, 2, 3, 4, 5, 6, 7].map(async (no) => (await page(id, no)).printedPage));
    expect(kept).toEqual(["12", "SMITH 000123", null, null, null, null, "13"]);
    expect((await raw((await page(id, 7)).id)).unshown).toBe("struck out");
  });

  it("goes wherever the page is cited: what search finds, and a citation read again", async () => {
    const id = await record(contract, [read(1, { text: "The demurrage clause was struck.", printedPage: "SMITH 000123" }), read(2, { text: "Demurrage again." })]);
    expect((await searchRecordPages(db, danaM, contract, "demurrage")).map((h) => [h.pageNo, h.printedPage]).sort()).toEqual([[1, "SMITH 000123"], [2, null]]);
    const now = await pageReadings(db, danaM, [{ fileId: id, pageNo: 1 }, { fileId: id, pageNo: 2 }]);
    expect([1, 2].map((no) => now.get(`${id}:${no}`)!.printedPage)).toEqual(["SMITH 000123", null]);
  });

  it("is told only to somebody who can open the page", async () => {
    const id = await record(ridgeway, [read(1, { printedPage: "12" })]);
    expect((await recordPageText(db, samM, id, 1))!.printedPage).toBe("12");
    expect(await recordPageText(db, priyaM, id, 1)).toBeNull();
    expect((await pageReadings(db, priyaM, [{ fileId: id, pageNo: 1 }])).size).toBe(0);
  });
});

describe("a page that was read before its number had a place", () => {
  it("gets it once, and nothing else about the page changes: not its text, its revision or what cites it", async () => {
    const id = await record(contract, [read(1)]);
    const before = await raw((await page(id)).id);
    const pageId = before.id as string;
    expect(await keepPrintedPage(db, pageId, "12")).toBe(true);
    const after = await raw(pageId);
    expect(Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]))).toEqual(["printed_page"]);
    expect(after).toMatchObject({ printed_page: "12", text_revision: 1 });
    // Read again by somebody else, or read differently: the first stays.
    expect(await keepPrintedPage(db, pageId, "12")).toBe(false);
    expect(await keepPrintedPage(db, pageId, "13")).toBe(false);
    expect((await page(id)).printedPage).toBe("12");
  });

  it("two people opening it at once keep one number", async () => {
    const id = await record(contract, [read(1)]);
    const { id: pageId } = await page(id);
    expect((await Promise.all(["12", "12", "12"].map((no) => keepPrintedPage(db, pageId, no)))).sort()).toEqual([false, false, true]);
  });

  it("keeps nothing that isn't a number, for no page and for one there isn't", async () => {
    const id = await record(contract, [read(1)]);
    const { id: pageId } = await page(id);
    for (const said of [null, "", "Page 12", "12\u202e", "A".repeat(39) + "1234", "=1+1"]) expect(await keepPrintedPage(db, pageId, said)).toBe(false);
    expect(await keepPrintedPage(db, "0badc0de-0000-4000-8000-000000000000", "12")).toBe(false);
    expect(await keepPrintedPage(db, "not a page", "12")).toBe(false);
    // The database refuses it too, whoever asks.
    for (const said of ["Page 12", "12\n", "12\u202e", "", "12345", `A${"1".repeat(41)}`])
      expect(await refusal(db.asServer((q) => q.query("select private.keep_printed_page($1, $2)", [pageId, said]))), said).toMatchObject({ code: "23514" });
    expect((await page(id)).printedPage).toBeNull();
  });
});

describe("a page that was corrected, typed in or read again", () => {
  it("keeps the number it had", async () => {
    const id = await record(contract, [read(1, { printedPage: "12" }), unread(2, { printedPage: "13" }), unread(3, { printedPage: "14" })]);
    expect(await correctRecordPageText(db, danaM, { pageId: (await page(id)).id, revision: 1, text: "Notice was given by the shipper.", reason: "Misread" })).toBe("saved");
    expect(await typeInRecordPage(db, danaM, { pageId: (await page(id, 2)).id, revision: 1, text: "Received by the clerk." })).toBe("saved");
    // The second reading found no number, or another one: the page's own stays.
    expect(await readUnreadPage(db, dana, id, 1, read(3, { textSource: "ocr", printedPage: "99" }))).toBe("saved");
    expect(await Promise.all([1, 2, 3].map(async (no) => [(await page(id, no)).textSource, (await page(id, no)).printedPage]))).toEqual([["layer", "12"], ["typed", "13"], ["ocr", "14"]]);
  });

  it("can still get one when it had none, at the revision it has", async () => {
    const id = await record(contract, [read(1), unread(2), unread(3)]);
    await correctRecordPageText(db, danaM, { pageId: (await page(id)).id, revision: 1, text: "Notice was given. Notice was given again.", reason: "Misread" });
    await typeInRecordPage(db, danaM, { pageId: (await page(id, 2)).id, revision: 1, text: "Received by the clerk." });
    await readUnreadPage(db, dana, id, 1, read(3, { textSource: "ocr" }));
    for (const [no, number] of [[1, "12"], [2, "13"], [3, "14"]] as const) {
      const { id: pageId } = await page(id, no);
      expect(await keepPrintedPage(db, pageId, number)).toBe(true);
      expect(await raw(pageId)).toMatchObject({ printed_page: number, text_revision: 2 });
    }
    // And the page goes on as before: a passage is chosen on the reading it was, and it can be corrected again.
    const { id: pageId } = await page(id);
    expect(await pickRecordPassage(db, danaM, { pageId, revision: 2, quote: "Notice was given", start: 18, end: 34 })).toBe("saved");
    expect(await correctRecordPageText(db, danaM, { pageId, revision: 2, text: "No notice was given.", reason: "Misread" })).toBe("saved");
    expect(await page(id)).toMatchObject({ text: "No notice was given.", printedPage: "12" });
  });
});

describe("only the server keeps it", () => {
  it("a member and an anonymous caller are refused by the function, and the setting alone writes nothing", async () => {
    const id = await record(contract, [read(1)]);
    const { id: pageId } = await page(id);
    const ask = "select private.keep_printed_page($1, '12')";
    for (const refused of [asUser(pg, dana, (tx) => tx.query(ask, [pageId])), asAnon(pg, (tx) => tx.query(ask, [pageId]))]) expect(await refusal(refused)).toMatchObject({ code: "42501" });
    const wrote = asUser(pg, dana, async (tx) => {
      await tx.query("select set_config('spector.page_number', $1, true)", [pageId]);
      return tx.query("update public.evidence_pages set printed_page = '12' where id = $1", [pageId]);
    });
    expect(await refusal(wrote)).toMatchObject({ code: "42501" });
    expect((await page(id)).printedPage).toBeNull();
  });

  it("and it can only be added: never changed, taken away, or slipped in with something else", async () => {
    const id = await record(contract, [read(1), read(2, { printedPage: "13" })]);
    const [bare, numbered] = [(await page(id)).id, (await page(id, 2)).id];
    const write = (setting: string, target: string, set: string, on = target) =>
      refusal(db.asServer(async (q) => {
        await q.query("select set_config($1, $2, true)", [setting, on]);
        return q.query(`update public.evidence_pages set ${set} where id = $1`, [target]);
      }));
    const NUMBER = "spector.page_number";
    expect(await refusal(db.asServer((q) => q.query("update public.evidence_pages set printed_page = '12' where id = $1", [bare])))).toMatchObject(NEVER);
    expect(await write(NUMBER, bare, "printed_page = '12'", numbered)).toMatchObject(NEVER);
    for (const set of ["printed_page = '12', text = 'Changed.'", "printed_page = '12', text_revision = 2", "printed_page = '12', quality = 'low_confidence', quality_reason = 'x'", "text = 'Changed.'"])
      expect(await write(NUMBER, bare, set), set).toMatchObject(NEVER);
    for (const set of ["printed_page = '14'", "printed_page = null"]) expect(await write(NUMBER, numbered, set), set).toMatchObject(NEVER);
    // Nor with a correction, a typing or a second reading.
    for (const setting of ["spector.page_correction", "spector.page_reading", "spector.page_typing"])
      expect(await write(setting, bare, "text = 'Changed.', text_revision = 2, printed_page = '12'"), setting).toMatchObject(NEVER);
    expect([await page(id), await page(id, 2)]).toMatchObject([{ text: "Notice was given by the carrier.", printedPage: null }, { printedPage: "13" }]);
  });
});

// Last: it takes the column away.
describe("for the minutes before the database has a place for it", () => {
  it("pages are read, found and written as before, without a number", async () => {
    const old = await record(contract, [read(1, { text: "The estoppel letter.", printedPage: "12" })]);
    await pg.query("alter table public.evidence_pages drop column printed_page cascade");
    await pg.query("drop function private.keep_printed_page(uuid, text)");
    expect(await page(old)).toMatchObject({ text: "The estoppel letter.", printedPage: null });
    const id = await record(contract, [read(1, { text: "Another estoppel letter.", printedPage: "12", unshown: "struck out" }), read(2)]);
    expect(await page(id)).toMatchObject({ text: "Another estoppel letter.", printedPage: null });
    expect((await raw((await page(id)).id)).unshown).toBe("struck out");
    expect((await searchRecordPages(db, danaM, contract, "estoppel")).map((h) => h.printedPage)).toEqual([null, null]);
    expect((await pageReadings(db, danaM, [{ fileId: id, pageNo: 1 }])).get(`${id}:1`)!.printedPage).toBeNull();
    // What else is wrong with a page is still said.
    await expect(writeRecordPages(db, id, [read(2, { printedPage: "13" })])).rejects.toMatchObject({ code: "23505" });
  });
});
