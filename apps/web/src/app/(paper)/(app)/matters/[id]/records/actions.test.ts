import { beforeEach, describe, expect, it, vi } from "vitest";
import { WORD_FILE } from "@/lib/record-files";

/** Filing a record: what the browser says of the file is checked, and what the database answers is told in words. */

const fileRecord = vi.fn();
const getRecord = vi.fn();
vi.mock("@spector/db", async (importActual) => ({
  ...(await importActual<typeof import("@spector/db")>()),
  fileRecord: (...a: unknown[]) => fileRecord(...a),
  getRecord: (...a: unknown[]) => getRecord(...a),
}));
vi.mock("@/lib/firm", () => ({ firmContext: async () => ({ db: {}, member: { userId: "u1", firmId: "f1" } }) }));
vi.mock("@/lib/evidence-storage", () => ({ evidenceStore: () => ({ signUpload: async (path: string) => `https://storage.example/${path}` }) }));
vi.mock("@/workflows/ingest-record", () => ({ ingestRecordWorkflow: vi.fn() }));
vi.mock("workflow/api", () => ({ start: vi.fn() }));

const { fileMatterRecord } = await import("./actions");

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
  });
});
