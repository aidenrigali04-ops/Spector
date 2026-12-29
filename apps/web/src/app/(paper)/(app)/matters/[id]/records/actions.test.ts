import { beforeEach, describe, expect, it, vi } from "vitest";
import { WORD_FILE } from "@/lib/record-files";

/** Filing a record: what the browser says of the file is checked, and what the database answers is told in words. */

const fileRecord = vi.fn();
const getRecord = vi.fn();
const db = { retry: vi.fn(), finish: vi.fn(), fail: vi.fn(), list: vi.fn(), unread: vi.fn(), refuse: vi.fn() };
vi.mock("@spector/db", async (importActual) => ({
  ...(await importActual<typeof import("@spector/db")>()),
  fileRecord: (...a: unknown[]) => fileRecord(...a),
  getRecord: (...a: unknown[]) => getRecord(...a),
  retryRecordProcessing: (...a: unknown[]) => db.retry(...a),
  finishRecordProcessing: (...a: unknown[]) => db.finish(...a),
  failRecordProcessing: (...a: unknown[]) => db.fail(...a),
  listRecords: (...a: unknown[]) => db.list(...a),
  unreadPageCounts: (...a: unknown[]) => db.unread(...a),
  refuseIfViewOnly: (...a: unknown[]) => db.refuse(...a),
}));
vi.mock("@/lib/firm", () => ({ firmContext: async () => ({ db: {}, member: { userId: "u1", firmId: "f1" } }) }));
vi.mock("@/lib/evidence-storage", () => ({ evidenceStore: () => ({ signUpload: async (path: string) => `https://storage.example/${path}` }) }));
vi.mock("@/workflows/ingest-record", () => ({ ingestRecordWorkflow: vi.fn() }));
const start = vi.fn();
vi.mock("workflow/api", () => ({ start: (...a: unknown[]) => start(...a) }));
const declined = vi.fn();
vi.mock("@/server/ai/consent", () => ({ matterClientDeclinedAi: (...a: unknown[]) => declined(...a) }));

const { fileMatterRecord, listMatterRecords, readMatterRecordAgain } = await import("./actions");

const MATTER = "5eed0000-0000-4000-8000-0000000a0001";
const input = { name: "Lease.docx", sha256: "a".repeat(64), bytes: 2048, type: WORD_FILE } as const;

beforeEach(() => {
  fileRecord.mockReset().mockResolvedValue({ outcome: "filed", id: "r1", storagePath: "w/m/r1.docx" });
  getRecord.mockReset();
});

describe("filing a record", () => {
  it("files it as what it is, and signs its upload", async () => {
    expect(await fileMatterRecord(MATTER, input)).toEqual({ ok: true, id: "r1", uploadUrl: "https://storage.example/w/m/r1.docx" });
    expect(fileRecord).toHaveBeenCalledWith({}, { userId: "u1", firmId: "f1" }, MATTER, input);
  });

  it("takes no other kind of file, whatever the browser says", async () => {
    for (const bad of [{ ...input, type: "text/html" }, { ...input, type: undefined }, { ...input, bytes: 201 * 1024 * 1024 }])
      expect(await fileMatterRecord(MATTER, bad as never)).toEqual({ ok: false, message: "Only a PDF, a Word file or a photo up to 200 MB with a name can be added." });
    expect(fileRecord).not.toHaveBeenCalled();
  });

  it("says a Word file has to wait while the database is still the one before", async () => {
    fileRecord.mockResolvedValue({ outcome: "not_yet" });
    expect(await fileMatterRecord(MATTER, input)).toEqual({ ok: false, message: "Only PDFs can be added right now. Try this file again in a few minutes." });
  });

  it("signs an unfinished upload again, and points to a file that's already there", async () => {
    fileRecord.mockResolvedValue({ outcome: "duplicate", existingId: "r0" });
    getRecord.mockResolvedValue({ id: "r0", status: "queued", removedAt: null, storagePath: "w/m/r0.docx" });
    expect(await fileMatterRecord(MATTER, input)).toEqual({ ok: true, id: "r0", uploadUrl: "https://storage.example/w/m/r0.docx" });
    getRecord.mockResolvedValue({ id: "r0", status: "ready", removedAt: null, storagePath: "w/m/r0.docx" });
    expect(await fileMatterRecord(MATTER, input)).toEqual({ ok: false, message: "This file is already on the matter.", existingId: "r0" });
    // One that couldn't be read: what to do about it depends on why.
    for (const [failure, todo] of [
      ["Spector couldn't finish reading this record.", "Choose Try again beside it."],
      ["The record wasn't found in storage. Remove it and add it again.", "Remove it and add it again."],
    ]) {
      getRecord.mockResolvedValue({ id: "r0", status: "failed", failure, removedAt: null, storagePath: "w/m/r0.docx" });
      expect(await fileMatterRecord(MATTER, input)).toMatchObject({ message: `This file is already on the matter, and Spector couldn't read it. ${todo}` });
    }
  });
});

describe("reading a record a second time", () => {
  const ID = "33333333-3333-4333-8333-333333333333";
  const MEMBER = { userId: "u1", firmId: "f1" };
  const failed = { id: ID, matterId: MATTER, status: "failed", failure: "Spector couldn't finish reading this record.", removedAt: null };
  const ready = { ...failed, status: "ready", failure: null };
  beforeEach(() => {
    for (const f of [...Object.values(db), start, declined]) f.mockReset();
    declined.mockResolvedValue(false);
    getRecord.mockResolvedValue(failed);
    db.retry.mockResolvedValue("record");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("claims it, then starts it for whoever asked, and says what it's for", async () => {
    expect(await readMatterRecordAgain(ID)).toEqual({ ok: true });
    expect(start.mock.calls[0]![1]).toEqual([{ fileId: ID, firmId: "f1", memberId: "u1", again: "record" }]);
    getRecord.mockResolvedValue(ready);
    db.retry.mockResolvedValue("pages");
    expect(await readMatterRecordAgain(ID)).toEqual({ ok: true });
    expect(start.mock.calls[1]![1]).toEqual([{ fileId: ID, firmId: "f1", memberId: "u1", again: "pages" }]);
    // Somebody else asked first: one reading.
    db.retry.mockResolvedValue(null);
    expect(await readMatterRecordAgain(ID)).toEqual({ ok: true });
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("claims nothing for a file no reading would change, a client who still declines, or a record that's gone", async () => {
    getRecord.mockResolvedValue({ ...failed, failure: "The file is not a readable PDF." });
    expect(await readMatterRecordAgain(ID)).toEqual({ ok: false, message: "The file is not a readable PDF." });
    getRecord.mockResolvedValue(ready);
    declined.mockResolvedValue(true);
    expect(await readMatterRecordAgain(ID)).toMatchObject({ ok: false, message: expect.stringContaining("This client declined AI use") });
    for (const gone of [null, { ...failed, removedAt: "2026-12-29T10:00:00Z" }]) {
      getRecord.mockResolvedValue(gone);
      expect(await readMatterRecordAgain(ID)).toMatchObject({ ok: false, message: expect.stringContaining("was removed") });
    }
    // The answer couldn't be looked up.
    getRecord.mockResolvedValue(ready);
    declined.mockRejectedValue(new Error("down"));
    expect(await readMatterRecordAgain(ID)).toMatchObject({ ok: false });
    expect(await readMatterRecordAgain("not an id")).toMatchObject({ ok: false });
    expect(db.retry).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });

  it("that doesn't start leaves a failed record failed and a ready one ready, each saying so", async () => {
    start.mockRejectedValue(new Error("down"));
    expect(await readMatterRecordAgain(ID)).toMatchObject({ ok: false });
    expect(db.fail).toHaveBeenCalledExactlyOnceWith({}, ID, "Spector couldn't start reading this record.");
    getRecord.mockResolvedValue(ready);
    db.retry.mockResolvedValue("pages");
    expect(await readMatterRecordAgain(ID)).toMatchObject({ ok: false });
    expect(db.finish).toHaveBeenCalledExactlyOnceWith({}, ID, "Spector couldn't start reading this record.");
    expect(db.fail).toHaveBeenCalledTimes(1);
  });

  it("the list counts the pages left unread only while they can be read", async () => {
    db.list.mockResolvedValue([ready, { ...ready, id: "r2" }]);
    db.unread.mockResolvedValue(new Map([[ID, 3]]));
    expect((await listMatterRecords(MATTER))!.map((r) => r.pagesUnread)).toEqual([3, 0]);
    declined.mockResolvedValue(true);
    expect((await listMatterRecords(MATTER))!.map((r) => r.pagesUnread)).toEqual([0, 0]);
    declined.mockClear();
    db.unread.mockResolvedValue(new Map());
    await listMatterRecords(MATTER);
    expect(declined).not.toHaveBeenCalled();
    expect(db.unread).toHaveBeenCalledWith({}, MEMBER, MATTER, expect.stringContaining("declined AI use"));
  });
});
