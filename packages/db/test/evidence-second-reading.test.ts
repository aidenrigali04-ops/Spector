import { beforeAll, describe, expect, it } from "vitest";
import {
  claimRecordProcessing,
  correctRecordPageText,
  failRecordProcessing,
  fileRecord,
  finishRecordProcessing,
  getRecord,
  highestRecordPage,
  listPageCorrections,
  listRecordPages,
  readUnreadPage,
  removeRecord,
  restoreRecord,
  retryRecordProcessing,
  searchRecordPages,
  SEED,
  startRecordReview,
  unreadPageCounts,
  unreadRecordPages,
  writeRecordPages,
  type SpectorDb,
} from "../src";
import { asAnon, asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Case Review: a second reading. A record that failed goes on from the last page stored, claimed once. A page left
 * unread takes what a later reading found as its next revision, once: a page with text is never read over, nothing else
 * about it changes, and its history keeps that it was unread and why.
 */
const { dana, sam, priya } = SEED.people;
const danaM = { userId: dana, firmId: SEED.firmId };
const priyaM = { userId: priya, firmId: SEED.firmId };
const contract = SEED.matters.contractDispute; // open to the firm
const ridgeway = SEED.matters.ridgewayAcquisition; // walled: Dana and Sam

const DECLINED = "This client declined AI use, so Spector didn't read this page's image.";
const NOTE = "Orthopedic follow up: lumbar strain, resolving by May.";
const read = (pageNo: number, over: object = {}) => ({ pageNo, text: NOTE, textSource: "ocr" as const, quality: "ok" as const, ...over });
const unread = (pageNo: number, qualityReason = DECLINED) => ({ pageNo, text: "", textSource: "none" as const, quality: "unreadable" as const, qualityReason, rotation: 90 as const, imageHash: "00ff00ff00ff00ff", imagePath: `p${pageNo}.png` });

let pg: TestPg;
let db: SpectorDb;
let n = 0;

async function record(matter: string, pages: Parameters<typeof writeRecordPages>[2], done = true): Promise<string> {
  n += 1;
  const r = await fileRecord(db, danaM, matter, { name: `Scan ${n}.pdf`, sha256: n.toString(16).padStart(64, "0"), bytes: 100 });
  if (r.outcome !== "filed") throw new Error(r.outcome);
  await claimRecordProcessing(db, r.id);
  await writeRecordPages(db, r.id, pages);
  if (done) await finishRecordProcessing(db, r.id);
  return r.id;
}
const page = async (fileId: string, pageNo: number) => (await listRecordPages(db, danaM, fileId)).find((p) => p.pageNo === pageNo)!;
const raw = async (id: string) => (await pg.query<Record<string, unknown>>("select * from public.evidence_pages where id = $1", [id])).rows[0]!;
const audited = async (target: string) =>
  (await pg.query<{ action: string; summary: string; actor: string }>("select action, summary, actor_id::text as actor from public.audit_events where target_type = 'evidence_file' and target_id = $1 order by id", [target])).rows;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 120_000);

describe("asking for a second reading", () => {
  it("a record that failed is claimed once, goes on after the pages it has, and the log says who asked", async () => {
    const id = await record(contract, [{ pageNo: 1, text: "Intake form, 03/03/2026.", textSource: "layer", quality: "ok" }], false);
    await failRecordProcessing(db, id, "Spector couldn't read this record. Try again.");
    const asked = await Promise.all([retryRecordProcessing(db, danaM, id, DECLINED), retryRecordProcessing(db, priyaM, id, DECLINED)]);
    expect(asked.filter(Boolean)).toEqual(["record"]);
    expect(await getRecord(db, danaM, id)).toMatchObject({ status: "processing", failure: null });
    expect(await claimRecordProcessing(db, id)).toMatchObject({ id });
    expect(await highestRecordPage(db, id)).toBe(1);
    const lines = (await audited(id)).filter((a) => a.action === "evidence.read_again");
    expect(lines).toEqual([{ action: "evidence.read_again", summary: `Had the record Scan ${n}.pdf read again`, actor: asked[0] ? dana : priya }]);
  });

  it("a ready record is claimed only for pages left unread for that reason", async () => {
    const id = await record(contract, [read(1), unread(2), unread(3, "Too faint")]);
    const faint = await record(contract, [read(1), unread(2, "Too faint")]);
    expect(await retryRecordProcessing(db, danaM, faint, DECLINED)).toBeNull();
    expect(await getRecord(db, danaM, faint)).toMatchObject({ status: "ready" });
    expect(await unreadPageCounts(db, danaM, contract, DECLINED)).toEqual(new Map([[id, 1]]));
    expect(await retryRecordProcessing(db, danaM, id, DECLINED)).toBe("pages");
    expect(await unreadRecordPages(db, id, DECLINED)).toEqual([{ pageNo: 2, revision: 1 }]);
    expect(await unreadRecordPages(db, id, DECLINED, 2)).toEqual([]);
    // What a second reading couldn't do is said beside a record that's still ready.
    await finishRecordProcessing(db, id, "Spector couldn't read the pages left.");
    expect(await getRecord(db, danaM, id)).toMatchObject({ status: "ready", failure: "Spector couldn't read the pages left.", pagesFlagged: 2 });
  });

  it("isn't for a record that's being read, was removed, or is another firm's; and a walled matter's pages aren't counted", async () => {
    const reading = await record(contract, [unread(1)], false);
    expect(await retryRecordProcessing(db, danaM, reading, DECLINED)).toBeNull();
    const removed = await record(contract, [unread(1)]);
    expect(await removeRecord(db, danaM, removed)).toBe("ok");
    expect(await retryRecordProcessing(db, danaM, removed, DECLINED)).toBeNull();
    const walled = await record(ridgeway, [unread(1)]);
    expect(await retryRecordProcessing(db, { userId: dana, firmId: "0badc0de-0000-4000-8000-000000000000" }, walled, DECLINED)).toBeNull();
    expect(await unreadPageCounts(db, priyaM, ridgeway, DECLINED)).toEqual(new Map());
    expect(await unreadPageCounts(db, danaM, ridgeway, DECLINED)).toEqual(new Map([[walled, 1]]));
  });
});

describe("reading a page that was left unread", () => {
  it("gives it its text as the next revision, changes nothing else about it, and keeps that it was unread and why", async () => {
    const id = await record(contract, [unread(1)]);
    const before = await raw((await page(id, 1)).id);
    expect(await readUnreadPage(db, dana, id, 1, read(1, { quality: "low_confidence", qualityReason: "Some words are illegible" }))).toBe("saved");
    const after = await raw(before.id as string);
    const changed = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k])).sort();
    expect(changed).toEqual(["quality", "quality_reason", "search", "text", "text_revision", "text_source"]);
    expect(await page(id, 1)).toMatchObject({ text: NOTE, textSource: "ocr", quality: "low_confidence", qualityReason: "Some words are illegible", textRevision: 2 });
    expect(await listPageCorrections(db, danaM, id)).toEqual([expect.objectContaining({ pageNo: 1, revision: 1, text: "", reason: DECLINED, byName: "Dana Okafor" })]);
    // It isn't a correction, and the log doesn't call it one.
    expect((await audited(id)).map((a) => a.action)).not.toContain("evidence.page_corrected");
  });

  it("is then found by search, taken by a review, and can be corrected as any page", async () => {
    const id = await record(contract, [unread(1)]);
    const text = "Radiology: hairline fracture of the scaphoid.";
    const earlier = await startRecordReview(db, danaM, contract);
    expect(await searchRecordPages(db, danaM, contract, "scaphoid fracture")).toEqual([]);
    expect(await readUnreadPage(db, dana, id, 1, read(1, { text }))).toBe("saved");
    expect(await searchRecordPages(db, danaM, contract, "scaphoid fracture")).toEqual([expect.objectContaining({ fileId: id, pageNo: 1, revision: 2, text })]);
    const later = await startRecordReview(db, danaM, contract, { refreshFrom: earlier.outcome === "started" ? earlier.id : null });
    const outcomes = await pg.query<{ review: string; outcome: string; revision: number }>(
      "select review_id::text as review, outcome, text_revision as revision from public.record_review_pages where file_id = $1 order by text_revision",
      [id],
    );
    expect(outcomes.rows).toEqual([
      { review: (earlier as { id: string }).id, outcome: "excluded", revision: 1 },
      { review: (later as { id: string }).id, outcome: "pending", revision: 2 },
    ]);
    expect(await correctRecordPageText(db, danaM, { pageId: (await page(id, 1)).id, revision: 2, text: `${text} Left hand.`, reason: "A line was missed" })).toBe("saved");
    expect((await audited(id)).filter((a) => a.action === "evidence.page_corrected")).toHaveLength(1);
  });

  it("a page that has text is never read over: not one read, not one corrected, not at an older revision", async () => {
    const id = await record(contract, [read(1), unread(2), read(3, { quality: "low_confidence", qualityReason: "Faint" })]);
    expect(await readUnreadPage(db, dana, id, 1, read(1, { text: "Something else entirely, read again." }))).toBe("stale");
    const third = await page(id, 3);
    expect(await correctRecordPageText(db, danaM, { pageId: third.id, revision: 1, text: "Typed by Dana from the image.", reason: "Faint" })).toBe("saved");
    for (const revision of [1, 2]) expect(await readUnreadPage(db, dana, id, revision, read(3))).toBe("stale");
    expect((await page(id, 3)).text).toBe("Typed by Dana from the image.");
    expect(await readUnreadPage(db, dana, id, 2, read(2))).toBe("stale");
    // Two readings at once: one is kept, and the other isn't.
    const both = await Promise.all([readUnreadPage(db, dana, id, 1, read(2, { text: "The first reading of page two." })), readUnreadPage(db, sam, id, 1, read(2, { text: "The second reading of page two." }))]);
    expect([...both].sort()).toEqual(["saved", "stale"]);
    expect(await page(id, 2)).toMatchObject({ textRevision: 2, text: both[0] === "saved" ? "The first reading of page two." : "The second reading of page two." });
  });

  it("one on a record that was removed meanwhile is left as it was, and can be read once the record is back", async () => {
    const id = await record(contract, [unread(1)]);
    expect(await removeRecord(db, danaM, id)).toBe("ok");
    expect(await unreadRecordPages(db, id, DECLINED)).toEqual([]);
    expect(await readUnreadPage(db, dana, id, 1, read(1))).toBe("not_found");
    expect(await restoreRecord(db, danaM, id)).toBe("ok");
    expect(await page(id, 1)).toMatchObject({ textRevision: 1, text: "", qualityReason: DECLINED });
    expect(await listPageCorrections(db, danaM, id)).toEqual([]);
    expect(await readUnreadPage(db, dana, id, 1, read(1))).toBe("saved");
  });

  it("nobody can type into a page that was never read, so there's no typed text for a reading to meet", async () => {
    const id = await record(contract, [unread(1)]);
    const { id: pageId } = await page(id, 1);
    const [typed, was] = await Promise.all([
      correctRecordPageText(db, danaM, { pageId, revision: 1, text: "Typed from the image", reason: "Not read" }),
      readUnreadPage(db, dana, id, 1, read(1)),
    ]);
    // Typing first is refused, as the page has no reading to correct; typing after it is of an older revision.
    expect(["invalid", "stale"]).toContain(typed);
    expect(was).toBe("saved");
    expect(await page(id, 1)).toMatchObject({ text: NOTE, textRevision: 2 });
  });

  it("one read and found illegible keeps its own reason, and isn't asked for again", async () => {
    const id = await record(contract, [unread(1)]);
    expect(await readUnreadPage(db, dana, id, 1, { ...unread(1, "Fax too faint") })).toBe("saved");
    expect(await page(id, 1)).toMatchObject({ quality: "unreadable", text: "", qualityReason: "Fax too faint", textRevision: 2 });
    expect(await unreadRecordPages(db, id, DECLINED)).toEqual([]);
  });

  it("refuses a reading that isn't one: text on an unreadable page, none on a read one, or a repeat", async () => {
    const id = await record(contract, [unread(1)]);
    for (const bad of [
      read(1, { text: "" }),
      read(1, { quality: "unreadable", qualityReason: "Faint" }),
      read(1, { quality: "duplicate", qualityReason: "Same as page 1" }),
      { ...unread(1), quality: "blank" as const },
      read(1, { textSource: "none" }),
    ]) {
      expect(await readUnreadPage(db, dana, id, 1, bad)).toBe("invalid");
    }
    expect(await page(id, 1)).toMatchObject({ textRevision: 1, text: "", qualityReason: DECLINED });
    expect(await listPageCorrections(db, danaM, id)).toEqual([]);
  });
});

describe("nobody signed in can do it", () => {
  const call = "select private.read_unread_page($1::uuid, 1, $2::uuid, 'Made up text.', 'ocr', 'ok', null)";

  it("the function itself refuses a member and an anonymous caller, and the setting isn't enough to write the page", async () => {
    const id = await record(contract, [unread(1)]);
    const { id: pageId } = await page(id, 1);
    const before = await raw(pageId);
    // Its own words, not a missing grant's: see 20261207500000_refuse_inside_record_work.sql.
    const refused = /only the server reads a page/;
    await expect(db.asMember(dana, (q) => q.query(call, [pageId, dana]))).rejects.toThrow(refused);
    await expect(asUser(pg, dana, (tx) => tx.query(call, [pageId, dana]))).rejects.toThrow(refused);
    // Before anything is looked up: a page there isn't gets the same answer.
    await expect(asUser(pg, dana, (tx) => tx.query(call, [SEED.firmId, dana]))).rejects.toThrow(refused);
    // An anonymous caller is turned away sooner, at the schema's door.
    await expect(asAnon(pg, (tx) => tx.query(call, [pageId, dana]))).rejects.toMatchObject({ code: "42501" });
    // And not by the missing grant that crashed the Supabase image.
    const grants = await pg.query<{ role: string; may: boolean }>(
      `select r as role, has_function_privilege(r, 'private.read_unread_page(uuid, integer, uuid, text, text, text, text)', 'execute') as may from unnest(array['anon', 'authenticated', 'service_role']) r`,
    );
    expect(grants.rows).toEqual([
      { role: "anon", may: true },
      { role: "authenticated", may: true },
      { role: "service_role", may: true },
    ]);
    await expect(
      db.asMember(dana, async (q) => {
        await q.query("select set_config('spector.page_reading', $1, true)", [pageId]);
        return q.query("update public.evidence_pages set text = 'x', text_source = 'ocr', quality = 'ok', quality_reason = null, text_revision = text_revision + 1 where id = $1", [pageId]);
      }),
    ).rejects.toThrow(/permission denied/);
    expect(await raw(pageId)).toEqual(before);
    expect(await listPageCorrections(db, danaM, id)).toEqual([]);
  });

  it("even for the server, a page changes only by its function: each setting opens its own case, for its own page", async () => {
    const id = await record(contract, [unread(1), unread(2), read(3)]);
    const [one, two, three] = [await page(id, 1), await page(id, 2), await page(id, 3)];
    const write = (setting: string, named: string, target: string, set: string) =>
      db.asServer(async (q) => {
        await q.query("select set_config($1, $2, true)", [setting, named]);
        return q.query(`update public.evidence_pages set ${set}, text_revision = text_revision + 1 where id = $1`, [target]);
      });
    const reading = "text = 'x', text_source = 'ocr', quality = 'ok', quality_reason = null";
    const never = /a page never changes once written/;
    // Another page's setting, a correction's, or none.
    await expect(write("spector.page_reading", two.id, one.id, reading)).rejects.toThrow(never);
    await expect(write("spector.page_correction", one.id, one.id, reading)).rejects.toThrow(never);
    await expect(write("spector.page_reading", "", one.id, reading)).rejects.toThrow(never);
    // A page that was read, whatever the setting says.
    await expect(write("spector.page_reading", three.id, three.id, "text = 'x'")).rejects.toThrow(never);
    // What a page is stays as it is.
    for (const also of ["rotation = 0", "image_hash = null", "image_path = 'other.png'", "page_no = 9", "unshown = 'x'", "created_at = created_at - interval '1 day'", `duplicate_of = '${three.id}', quality = 'duplicate', quality_reason = 'x'`]) {
      const set = also.includes("quality =") ? `text = 'x', text_source = 'ocr', ${also}` : `${reading}, ${also}`;
      await expect(write("spector.page_reading", one.id, one.id, set), also).rejects.toThrow(never);
    }
    expect(await page(id, 1)).toMatchObject({ textRevision: 1, text: "" });
  });
});
