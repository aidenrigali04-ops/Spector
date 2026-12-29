import { beforeEach, describe, expect, it, vi } from "vitest";

/** What becomes of a record, whatever its steps do. */

const steps = {
  claimRecordStep: vi.fn(),
  readBatchStep: vi.fn(),
  readWordStep: vi.fn(),
  finishRecordStep: vi.fn(),
  failRecordStep: vi.fn(async (_input: unknown, reason = "Spector couldn't read this record.") => reason),
};
vi.mock("./ingest-record-steps", () => steps);
const { ingestRecordWorkflow } = await import("./ingest-record");

const input = { fileId: "33333333-3333-4333-8333-333333333333", firmId: "f", memberId: "m" };
const claim = { id: input.fileId };

beforeEach(() => {
  vi.clearAllMocks();
  steps.claimRecordStep.mockResolvedValue({ claim, next: 1, word: false });
  steps.readWordStep.mockReset();
  steps.readBatchStep.mockReset();
});

describe("ingestRecordWorkflow", () => {
  it("reads a record batch after batch, from the first page not yet stored, and a Word file at once", async () => {
    steps.claimRecordStep.mockResolvedValueOnce({ claim, next: 51, word: false });
    steps.readBatchStep.mockResolvedValueOnce({ ok: true, pageCount: 120, next: 101 }).mockResolvedValueOnce({ ok: true, pageCount: 120, next: 151 });
    expect(await ingestRecordWorkflow(input)).toEqual({ outcome: "ready", pages: 120 });
    expect(steps.readBatchStep).toHaveBeenCalledTimes(2);
    steps.claimRecordStep.mockResolvedValueOnce({ claim, next: 1, word: true });
    steps.readWordStep.mockResolvedValueOnce({ ok: true, pageCount: 3, next: 4 });
    expect(await ingestRecordWorkflow(input)).toEqual({ outcome: "ready", pages: 3 });
    expect(steps.finishRecordStep).toHaveBeenCalledTimes(2);
    expect(steps.failRecordStep).not.toHaveBeenCalled();
  });

  it("leaves alone a record there's nothing to do for", async () => {
    steps.claimRecordStep.mockResolvedValueOnce(null);
    expect(await ingestRecordWorkflow(input)).toEqual({ outcome: "skipped" });
    expect(steps.failRecordStep).not.toHaveBeenCalled();
  });

  it("fails one that's refused, with the reason", async () => {
    steps.readBatchStep.mockResolvedValueOnce({ ok: false, reason: "The PDF is password-protected." });
    expect(await ingestRecordWorkflow(input)).toEqual({ outcome: "failed", reason: "The PDF is password-protected." });
    expect(steps.finishRecordStep).not.toHaveBeenCalled();
  });

  it("fails one whose reading never ends, so nobody waits on it for good", async () => {
    const died = new Error("Step exceeded max retries");
    steps.claimRecordStep.mockResolvedValue({ claim, next: 1, word: true });
    steps.readWordStep.mockRejectedValueOnce(died);
    expect(await ingestRecordWorkflow(input)).toEqual({ outcome: "failed", reason: "Spector couldn't read this record." });
    steps.claimRecordStep.mockResolvedValue({ claim, next: 1, word: false });
    steps.readBatchStep.mockResolvedValueOnce({ ok: true, pageCount: 120, next: 51 }).mockRejectedValueOnce(died);
    expect(await ingestRecordWorkflow(input)).toMatchObject({ outcome: "failed" });
    expect(steps.failRecordStep).toHaveBeenCalledTimes(2);
    expect(steps.finishRecordStep).not.toHaveBeenCalled();
  });
});
