import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Where a page's words stand: only for someone who can open the record, and only from the page's own text. */

vi.mock("server-only", () => ({}));
const currentMember = vi.fn();
vi.mock("@/lib/member", () => ({ currentMember: () => currentMember() }));
vi.mock("@/lib/firm", () => ({ firmContext: async () => ({ db: {}, member: { userId: "u1", firmId: "f1" } }) }));
const getRecord = vi.fn();
const recordPageText = vi.fn();
const keepPrintedPage = vi.fn();
vi.mock("@spector/db", async (importActual) => ({
  ...(await importActual<typeof import("@spector/db")>()),
  getRecord: (...a: unknown[]) => getRecord(...a),
  recordPageText: (...a: unknown[]) => recordPageText(...a),
  keepPrintedPage: (...a: unknown[]) => keepPrintedPage(...a),
}));
vi.mock("@/lib/evidence-storage", () => ({ evidenceStore: () => ({ signRead: async (path: string) => `https://storage.example/${path}` }) }));
const readPlaces = vi.fn();
vi.mock("@/lib/records-deps", () => ({ recordsClientFromEnv: () => ({ readPlaces }) }));

const { GET } = await import("./route");
const ID = "5eed0000-0000-4000-8000-0000000e0001";
const get = (page: string, id = ID) => GET(new Request(`http://localhost/api/crm/records/${id}/places?page=${page}&r=1`), { params: Promise.resolve({ id }) });
const RECORD = { id: ID, name: "Smith visit.pdf", type: "application/pdf", storagePath: "w/m/r.pdf", sha256: "a".repeat(64) };
const WORDS = [[0, 4, 100, 200, 300, 260]];
const PAGE = { id: "5eed0000-0000-4000-8000-0000000e0004", text: "Left elbow", textSource: "layer", printedPage: null };

const logged = vi.spyOn(console, "error").mockImplementation(() => {});
beforeEach(() => {
  currentMember.mockResolvedValue({ userId: "u1" });
  getRecord.mockResolvedValue(RECORD);
  recordPageText.mockResolvedValue(PAGE);
  keepPrintedPage.mockResolvedValue(true);
  readPlaces.mockResolvedValue({ text: "Left elbow", words: WORDS, printedPage: "12" });
});
afterEach(() => vi.clearAllMocks());

describe("a page's places", () => {
  it("come from the record's original, and nobody keeps them", async () => {
    const res = await get("4");
    expect([res.status, res.headers.get("cache-control"), await res.json()]).toEqual([200, "private, no-store", { words: WORDS, unplaced: [[5, 10]], printedPage: "12" }]);
    expect(recordPageText).toHaveBeenCalledWith({}, { userId: "u1", firmId: "f1" }, ID, 4);
    expect(readPlaces).toHaveBeenCalledWith({ sourceUrl: "https://storage.example/w/m/r.pdf", sha256: RECORD.sha256, pageNo: 4 }, expect.any(AbortSignal));
  });

  it("aren't given for a text somebody corrected since; the page's own number still is", async () => {
    recordPageText.mockResolvedValue({ ...PAGE, text: "Right elbow" });
    expect(await (await get("4")).json()).toEqual({ words: null, unplaced: [], printedPage: "12" });
    // One that was too long to keep whole starts as the original does.
    recordPageText.mockResolvedValue({ ...PAGE, text: "Left" });
    expect(await (await get("4")).json()).toEqual({ words: WORDS, unplaced: [], printedPage: "12" });
  });

  it("aren't there for a visitor, for someone who can't open the record, for a scan, a photo or a page there isn't", async () => {
    currentMember.mockResolvedValueOnce(null);
    expect((await get("4")).status).toBe(401);
    getRecord.mockResolvedValueOnce(null);
    expect((await get("4")).status).toBe(404);
    recordPageText.mockResolvedValueOnce(null);
    expect((await get("4")).status).toBe(404);
    recordPageText.mockResolvedValueOnce({ ...PAGE, textSource: "ocr" });
    expect((await get("4")).status).toBe(404);
    getRecord.mockResolvedValueOnce({ ...RECORD, type: "image/jpeg" });
    expect((await get("4")).status).toBe(404);
    for (const [page, id] of [["0", ID], ["x", ID], ["", ID], ["4", "../../etc"]] as const) expect((await get(page, id)).status).toBe(404);
    expect(readPlaces).not.toHaveBeenCalled();
    expect(keepPrintedPage).not.toHaveBeenCalled();
  });

  it("can fail without the page: it says so, and logs no name", async () => {
    readPlaces.mockRejectedValueOnce(new Error("Couldn't read Smith visit.pdf"));
    expect((await get("4")).status).toBe(503);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("Smith");
  });
});

describe("the number printed on a page, seen as somebody opens it", () => {
  it("is kept for a page that has none yet, also one that was corrected, and only then", async () => {
    await get("4");
    recordPageText.mockResolvedValueOnce({ ...PAGE, text: "Right elbow" });
    await get("4");
    expect(keepPrintedPage.mock.calls).toEqual([[{}, PAGE.id, "12"], [{}, PAGE.id, "12"]]);
    keepPrintedPage.mockClear();
    recordPageText.mockResolvedValueOnce({ ...PAGE, printedPage: "12" });
    expect((await (await get("4")).json()).printedPage).toBe("12");
    readPlaces.mockResolvedValueOnce({ text: "Left elbow", words: WORDS, printedPage: null });
    expect((await (await get("4")).json()).printedPage).toBeNull();
    expect(keepPrintedPage).not.toHaveBeenCalled();
  });

  it("never keeps the page from opening: a refusal is logged by its kind, without a name or the number", async () => {
    keepPrintedPage.mockRejectedValueOnce(Object.assign(new Error('new row for "Smith visit.pdf" violates check: SMITH 000123'), { code: "23514" }));
    const res = await get("4");
    expect([res.status, await res.json()]).toEqual([200, { words: WORDS, unplaced: [[5, 10]], printedPage: "12" }]);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/smith/i);
  });
});
