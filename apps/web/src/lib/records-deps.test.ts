import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BrainError, ingestBatch, type RecordClaim, type VerifyRecordPage } from "@spector/brain";
import { fileRecord, finishRecordProcessing, getRecord, listRecordPages, openLocalDb, retryRecordProcessing, SEED, seedLocalFirm, startRecordProcessing, type LocalDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { EvidenceStore } from "./evidence-storage";
import { DECLINED_PAGE, SPENDING_LIMIT } from "./record-reasons";

/** What a record's pages are read with: the page reader is asked only for a client who hasn't said no to AI use. */

const readPageImage = vi.hoisted(() => vi.fn());
vi.mock("@spector/brain", async (importActual) => ({ ...(await importActual<typeof import("@spector/brain")>()), readPageImage: (...a: unknown[]) => readPageImage(...a) }));
vi.mock("./shared-stores", async (importActual) => ({ ...(await importActual<typeof import("./shared-stores")>()), productionLiveRefusal: async () => null }));
/** The steps of a second reading, as the workflow runs them, on this test's database and store. */
const world = vi.hoisted(() => ({ db: null as unknown, store: null as unknown, records: null as unknown }));
vi.mock("./db", () => ({ firmDbFromEnv: async () => world.db }));
vi.mock("./evidence-storage", () => ({ evidenceStore: () => world.store }));
vi.mock("workflow", () => ({ getStepMetadata: () => ({ attempt: 1, maxAttempts: 1 }), RetryableError: Error }));
const { ingestDeps } = await import("./records-deps");
const { ingestRecordWorkflow } = await import("@/workflows/ingest-record");

let db: LocalDb;
let dir: string;
const { dana } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const actor = { firmId: SEED.firmId, memberId: dana };
const server = (sql: string, params: unknown[] = []) => db.asServer((q) => q.query(sql, params));
const says = (client: string, consent: boolean | null) => server("update public.clients set ai_consent = $2 where id = $1", [client, consent]);

const store = { signRead: async (p: string) => p, signUpload: async (p: string) => p, readBase64: async () => "aW1hZ2U=" } as unknown as EvidenceStore;
let hashes = 0;
/** No two look alike, or the second would be kept as a copy of the first. */
const scan = (n: number): VerifyRecordPage => ({ page_no: n, text: "", chars: 0, rotation: 0, image_hash: String(++hashes).padStart(16, "0"), blank: false, needs_ocr: true, image_uploaded: true });
const TYPED = "Typed page. The lease ends on June 30, 2027.";
const typed = (): VerifyRecordPage => ({ ...scan(3), text: TYPED, chars: TYPED.length, needs_ocr: false });
const danaM = { userId: dana, firmId: SEED.firmId };

let filed = 0;
let last = "";
/** A new three-page record on a matter, two of its pages scans, read as the workflow reads it. */
async function readRecord(matterId: string = SEED.matters.contractDispute) {
  const sha256 = String(++filed).padStart(64, "0");
  const r = await fileRecord(db, { userId: dana, firmId: SEED.firmId }, matterId, { name: "Chart.pdf", sha256, bytes: 10 });
  if (r.outcome !== "filed") throw new Error(r.outcome);
  const claim: RecordClaim = (await startRecordProcessing(db, r.id))!;
  const records = { readPages: async () => ({ page_count: 3, pages: [scan(1), scan(2), typed()] }) };
  const deps = await ingestDeps(actor, { ANTHROPIC_API_KEY: "test-key" }, { db, store, records: records as never });
  await ingestBatch(deps, claim, 1, 3);
  last = r.id;
  return (await listRecordPages(db, { userId: dana, firmId: SEED.firmId }, r.id)).map((p) => [p.quality, p.text, p.qualityReason]);
}

const READ = "Seen on March 5 for neck pain after the collision.";
const DECLINED = ["unreadable", "", DECLINED_PAGE];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-reader-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  await server("update public.clients set ai_consent = null");
  let n = 0;
  readPageImage.mockReset().mockImplementation(async () => ({ text: `${READ} ${++n}`, legibility: "clear", reason: null }));
});

describe("the page reader", () => {
  it("reads the scans of a client who allowed AI use, or hasn't answered", async () => {
    for (const consent of [null, true]) {
      await says(bellhaven, consent);
      expect((await readRecord()).map(([quality]) => quality)).toEqual(["ok", "ok", "ok"]);
    }
    expect(readPageImage).toHaveBeenCalledTimes(4);
  });

  it("is never given a page of a client who declined, whose typed pages are read as before", async () => {
    await says(bellhaven, false);
    expect(await readRecord()).toEqual([DECLINED, DECLINED, ["ok", TYPED, null]]);
    expect(readPageImage).not.toHaveBeenCalled();
  });

  it("goes by the matter's own client", async () => {
    await says(ridgeway, false);
    expect((await readRecord())[0]![0]).toBe("ok");
  });

  it("stops at a no said while a record is being read", async () => {
    const deps = await ingestDeps(actor, { ANTHROPIC_API_KEY: "test-key" }, { db, store, records: {} as never });
    const claim = { matterId: SEED.matters.contractDispute } as RecordClaim;
    expect(await deps.readImage("aW1hZ2U=", claim, 1)).toMatchObject({ legibility: "clear" });
    await says(bellhaven, false);
    expect(await deps.readImage("aW1hZ2U=", claim, 2)).toEqual({ text: "", legibility: "illegible", reason: DECLINED_PAGE });
    expect(readPageImage).toHaveBeenCalledTimes(1);
  });

  it("reads nothing when the answer can't be looked up, so the batch is tried again", async () => {
    const down = { ...db, asServer: async () => Promise.reject(new Error("down")) } as unknown as LocalDb;
    const deps = await ingestDeps(actor, { ANTHROPIC_API_KEY: "test-key" }, { db: down, store, records: {} as never });
    await expect(deps.readImage("aW1hZ2U=", { matterId: SEED.matters.contractDispute } as RecordClaim, 1)).rejects.toThrow("down");
    expect(readPageImage).not.toHaveBeenCalled();
  });
});

describe("a second reading", () => {
  const pagesOf = async (id: string) => (await listRecordPages(db, danaM, id)).map((p) => [p.quality, p.text, p.qualityReason, p.textRevision]);
  /** A record whose two scans were left unread because the client had declined, ready as the workflow leaves it. */
  async function leftUnread() {
    await says(bellhaven, false);
    await readRecord();
    await finishRecordProcessing(db, last);
    const pages = [scan(1), { ...scan(2), hard_to_read: true }, typed()];
    world.db = db;
    world.store = store;
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    fetched = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const asked = JSON.parse(String(init.body)) as { first_page: number; last_page: number };
      fetched.push([asked.first_page, asked.last_page]);
      return Response.json({ page_count: 3, pages: pages.filter((p) => p.page_no >= asked.first_page && p.page_no <= asked.last_page) });
    });
    return last;
  }
  let fetched: number[][] = [];
  const again = async (id: string) => {
    const claimed = await retryRecordProcessing(db, danaM, id, DECLINED_PAGE);
    expect(claimed).toBe("pages");
    return ingestRecordWorkflow({ fileId: id, firmId: SEED.firmId, memberId: dana, again: claimed! });
  };

  it("reads the pages left unread once the client allows it, judged as at first, and no other page", async () => {
    const id = await leftUnread();
    await says(bellhaven, true);
    expect(await again(id)).toEqual({ outcome: "ready", pages: 3 });
    expect(await pagesOf(id)).toEqual([
      ["ok", `${READ} 1`, null, 2],
      ["low_confidence", `${READ} 2`, "The page is blurred, dark or faint", 2],
      ["ok", TYPED, null, 1],
    ]);
    expect(readPageImage).toHaveBeenCalledTimes(2);
    expect(fetched).toEqual([[1, 2]]);
    expect(await getRecord(db, danaM, id)).toMatchObject({ status: "ready", failure: null, pagesOcr: 1, pagesFlagged: 1 });
    expect(await retryRecordProcessing(db, danaM, id, DECLINED_PAGE)).toBeNull();
  });

  it("asks about the client before each page: with a no, they stay as they were, and can be read another day", async () => {
    const id = await leftUnread();
    expect(await again(id)).toMatchObject({ outcome: "ready" });
    expect(readPageImage).not.toHaveBeenCalled();
    expect((await pagesOf(id)).slice(0, 2)).toEqual([["unreadable", "", DECLINED_PAGE, 1], ["unreadable", "", DECLINED_PAGE, 1]]);
    await says(bellhaven, true);
    await again(id);
    expect(readPageImage).toHaveBeenCalledTimes(2);
  });

  it("that can't be done leaves the record ready, and says so beside it", async () => {
    const id = await leftUnread();
    await says(bellhaven, true);
    readPageImage.mockReset().mockRejectedValue(new BrainError("The month's limit was reached", "spend_cap"));
    expect(await again(id)).toMatchObject({ outcome: "ready" });
    expect(await getRecord(db, danaM, id)).toMatchObject({ status: "ready", failure: SPENDING_LIMIT, pagesFlagged: 2 });
  });
});
