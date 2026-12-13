import { BrainError, VerifyRejectedError, type RecordClaim } from "@spector/brain";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** A batch step's outcomes: stored pages go on, a refused file fails the record, a passing fault retries. */

const meta = { attempt: 1, maxAttempts: 3 };
vi.mock("workflow", () => ({ getStepMetadata: () => meta }));
const ingestBatch = vi.fn();
vi.mock("@spector/brain", async (importActual) => ({ ...(await importActual<typeof import("@spector/brain")>()), ingestBatch: (...a: unknown[]) => ingestBatch(...a) }));
const flush = vi.fn(async () => {});
const pagesWritten = vi.fn(async () => 50);
const ingestDeps = vi.fn(async () => ({ pagesWritten, flush }));
vi.mock("@/lib/records-deps", () => ({ ingestDeps: () => ingestDeps() }));

const { readBatchStep } = await import("./ingest-record-steps");

const input = { fileId: "33333333-3333-4333-8333-333333333333", firmId: "f", memberId: "m" };
const claim: RecordClaim = { id: input.fileId, workspaceId: "w", matterId: "x", sha256: "a".repeat(64), bytes: 10, storagePath: "p" };

beforeEach(() => {
  meta.attempt = 1;
  ingestBatch.mockReset();
  flush.mockClear();
});

describe("readBatchStep", () => {
  it("reads the batch after the last page stored, so a retry never writes a batch twice", async () => {
    ingestBatch.mockResolvedValue(120);
    expect(await readBatchStep(input, claim)).toEqual({ ok: true, pageCount: 120, next: 101 });
    expect(ingestBatch.mock.calls[0]!.slice(2)).toEqual([51, 100]);
    expect(flush).toHaveBeenCalled();
  });

  it("fails the record with the verify service's reason when it refuses the file", async () => {
    ingestBatch.mockRejectedValue(new VerifyRejectedError(422, "The uploaded file doesn't match the record that was filed."));
    expect(await readBatchStep(input, claim)).toEqual({ ok: false, reason: "The uploaded file doesn't match the record that was filed." });
  });

  it("fails the record without retrying when Spector isn't configured, with the public message only", async () => {
    ingestBatch.mockRejectedValue(new BrainError("Records are not configured: the verify service URL is missing", "config"));
    const r = await readBatchStep(input, claim);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("verify service URL");
  });

  it("throws a passing fault so the step retries, and fails the record on the last attempt", async () => {
    ingestBatch.mockRejectedValue(new Error("socket hang up"));
    await expect(readBatchStep(input, claim)).rejects.toThrow("socket hang up");
    meta.attempt = 3;
    expect(await readBatchStep(input, claim)).toEqual({ ok: false, reason: "Spector couldn't read this record. Upload it again, or try later." });
  });
});
