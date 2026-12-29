import { beforeEach, describe, expect, it, vi } from "vitest";

/** What becomes of a record, whatever its steps do. */

const steps = {
  claimRecordStep: vi.fn(),
  readBatchStep: vi.fn(),
  readWordStep: vi.fn(),
  readUnreadStep: vi.fn(),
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
  steps.readUnreadStep.mockReset().mockResolvedValue({ ok: true, after: null });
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

  describe("asked for a second time", () => {
    const LEFT = "Spector couldn't read the pages that were left.";

    it("goes on with a record that failed, then takes the pages left unread, batch after batch", async () => {
      steps.claimRecordStep.mockResolvedValueOnce({ claim, next: 51, word: false });
      steps.readBatchStep.mockResolvedValueOnce({ ok: true, pageCount: 90, next: 101 });
      steps.readUnreadStep.mockResolvedValueOnce({ ok: true, after: 40 }).mockResolvedValueOnce({ ok: true, after: null });
      expect(await ingestRecordWorkflow({ ...input, again: "record" })).toEqual({ outcome: "ready", pages: 90 });
      expect(steps.readUnreadStep.mock.calls.map((c) => c[2])).toEqual([0, 40]);
      expect(steps.finishRecordStep).toHaveBeenCalledWith({ ...input, again: "record" }, null);
      // At first there are none to take: nothing is asked for.
      steps.readUnreadStep.mockClear();
      steps.readBatchStep.mockResolvedValueOnce({ ok: true, pageCount: 1, next: 51 });
      await ingestRecordWorkflow(input);
      expect(steps.readUnreadStep).not.toHaveBeenCalled();
    });

    it("never fails a record that was ready, whatever happens: what's left is said beside it", async () => {
      const ready = { ...input, again: "pages" as const };
      steps.claimRecordStep.mockResolvedValue({ claim, next: 4, word: false });
      expect(await ingestRecordWorkflow(ready)).toEqual({ outcome: "ready", pages: 3 });
      steps.readUnreadStep.mockResolvedValueOnce({ ok: false, reason: "The limit was reached." });
      await ingestRecordWorkflow(ready);
      steps.readUnreadStep.mockRejectedValueOnce(new Error("Step exceeded max retries"));
      await ingestRecordWorkflow(ready);
      steps.claimRecordStep.mockRejectedValueOnce(new Error("Step exceeded max retries"));
      await ingestRecordWorkflow(ready);
      expect(steps.finishRecordStep.mock.calls.map((c) => c[1])).toEqual([null, "The limit was reached.", LEFT, LEFT]);
      expect(steps.readBatchStep).not.toHaveBeenCalled();
      expect(steps.failRecordStep).not.toHaveBeenCalled();
    });

    it("a record that failed and fails again says why", async () => {
      steps.readBatchStep.mockResolvedValueOnce({ ok: false, reason: "Spector couldn't finish reading this record." });
      expect(await ingestRecordWorkflow({ ...input, again: "record" })).toMatchObject({ outcome: "failed" });
      expect(steps.readUnreadStep).not.toHaveBeenCalled();
    });
  });
});
