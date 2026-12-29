import { BrainError, VerifyBusyError, VerifyRejectedError, type RecordClaim } from "@spector/brain";
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { p, wordFile } from "@/server/records/word-file";

/** A step's outcomes: stored pages go on, a refused file fails the record, a passing fault retries. */

const meta = { attempt: 1, maxAttempts: 4 };
vi.mock("workflow", () => ({
  getStepMetadata: () => meta,
  RetryableError: class extends Error {
    readonly retryAfter: unknown;
    constructor(message: string, options?: { retryAfter?: unknown }) {
      super(message);
      this.retryAfter = options?.retryAfter;
    }
  },
}));
const ingestBatch = vi.fn();
vi.mock("@spector/brain", async (importActual) => ({ ...(await importActual<typeof import("@spector/brain")>()), ingestBatch: (...a: unknown[]) => ingestBatch(...a) }));
const flush = vi.fn(async () => {});
const pagesWritten = vi.fn(async () => 50);
const ingestDeps = vi.fn(async () => ({ pagesWritten, flush }));
vi.mock("@/lib/records-deps", () => ({ ingestDeps: () => ingestDeps() }));

const stored = { count: 0, pages: vi.fn(async () => {}), claimed: vi.fn(async () => null as unknown), done: vi.fn(async () => {}), failed: vi.fn(async () => {}) };
vi.mock("@spector/db", async (importActual) => ({
  ...(await importActual<typeof import("@spector/db")>()),
  claimRecordProcessing: () => stored.claimed(),
  finishRecordProcessing: () => stored.done(),
  failRecordProcessing: (...a: unknown[]) => stored.failed(...(a as [])),
  highestRecordPage: async () => stored.count,
  writeRecordPages: (...a: unknown[]) => stored.pages(...(a as [])),
}));
const firmDb = vi.fn(async () => ({}) as unknown);
vi.mock("@/lib/db", () => ({ firmDbFromEnv: () => firmDb() }));
const read = vi.fn(async (): Promise<Uint8Array | null> => null);
const store = vi.fn(() => ({ read }) as unknown);
vi.mock("@/lib/evidence-storage", () => ({ evidenceStore: () => store() }));

const { claimRecordStep, failRecordStep, finishRecordStep, readBatchStep, readWordStep } = await import("./ingest-record-steps");

const input = { fileId: "33333333-3333-4333-8333-333333333333", firmId: "f", memberId: "m" };
const claim: RecordClaim = { id: input.fileId, workspaceId: "w", matterId: "x", sha256: "a".repeat(64), bytes: 10, storagePath: "p" };

beforeEach(() => {
  meta.attempt = 1;
  meta.maxAttempts = 4;
  ingestBatch.mockReset();
  flush.mockClear();
});
/** What a step throws to be tried again, and after how long. */
const again = (p: Promise<unknown>) => p.then((v) => v, (e: Error & { retryAfter?: unknown }) => `${e.message} ${e.retryAfter}`);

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
    meta.attempt = 4;
    expect(await readBatchStep(input, claim)).toEqual({ ok: false, reason: "Spector couldn't finish reading this record." });
  });

  it("waits its turn while other records are being read, longer each time, and not in step with them", async () => {
    meta.maxAttempts = readBatchStep.maxRetries! + 1;
    ingestBatch.mockRejectedValue(new VerifyBusyError("verify service returned HTTP 503"));
    const after = [];
    for (meta.attempt = 1; meta.attempt < meta.maxAttempts; meta.attempt++) after.push(Number(/ (\d+)$/.exec(String(await again(readBatchStep(input, claim))))![1]) / 1000);
    expect(after.slice(0, 3)).toEqual([11, 16, 21]); // 5, 10 and 15 seconds, and 6 more for this record.
    expect(Math.max(...after)).toBeLessThanOrEqual(75);
    expect(after.reduce((a, b) => a + b)).toBeGreaterThan(25 * 60);
    expect(await again(readBatchStep(input, { ...claim, id: input.fileId.replace(/33$/, "34") }))).toEqual({ ok: false, reason: "Spector couldn't finish reading this record." });
    meta.attempt = 1;
    expect(await again(readBatchStep(input, { ...claim, id: input.fileId.replace(/33$/, "34") }))).toBe("These pages wait for their turn. 12000");
    // A fault nobody expects ends it within four tries, however long it waited before.
    ingestBatch.mockRejectedValue(new Error("socket hang up"));
    meta.attempt = 7;
    await expect(readBatchStep(input, claim)).rejects.toThrow("socket hang up");
    meta.attempt = 8;
    expect(await readBatchStep(input, claim)).toMatchObject({ ok: false });
  });

  it("asks the page reader again when it was busy or down, a few times only, and not when it won't take the page", async () => {
    meta.maxAttempts = readBatchStep.maxRetries! + 1;
    for (const cause of [{ status: 429 }, { status: 529 }, new Error("dropped")]) {
      ingestBatch.mockRejectedValue(new BrainError("Model request failed", "provider", { cause }));
      meta.attempt = 1;
      expect(await again(readBatchStep(input, claim))).toBe("The page reader is busy. 30s");
      meta.attempt = 3;
      expect(await again(readBatchStep(input, claim))).toBe("The page reader is busy. 90s");
      meta.attempt = 4;
      expect(await readBatchStep(input, claim)).toMatchObject({ ok: false });
    }
    meta.attempt = 1;
    ingestBatch.mockRejectedValue(new BrainError("Model request failed", "provider", { cause: { status: 400 } }));
    expect(await readBatchStep(input, claim)).toMatchObject({ ok: false });
  });
});

describe("what's said of a record it gave up on", () => {
  it("is about the record: the spending limit is named, and nothing a check or an answer would say", async () => {
    ingestBatch.mockRejectedValue(new BrainError("The month's limit was reached", "spend_cap"));
    meta.attempt = 4;
    expect(await readBatchStep(input, claim)).toEqual({ ok: false, reason: "Spector reached its AI spending limit before it finished reading this record." });
    ingestBatch.mockRejectedValue(new BrainError("Model request failed", "provider", { cause: { status: 400 } }));
    expect(await readBatchStep(input, claim)).toEqual({ ok: false, reason: "Spector couldn't finish reading this record." });
  });
});

describe("the steps that need only the database", () => {
  it("wait for it, so a record never says it's being read for good", async () => {
    const down = new Error("connect ECONNREFUSED");
    for (const [step, call] of [
      [claimRecordStep, stored.claimed],
      [finishRecordStep, stored.done],
      [failRecordStep, stored.failed],
    ] as const) {
      expect(step.maxRetries).toBe(60);
      call.mockRejectedValueOnce(down);
      expect(await again(step(input))).toBe("The database didn't answer (Error). 1m");
    }
    meta.attempt = 4;
    stored.failed.mockRejectedValueOnce(down);
    await expect(failRecordStep(input)).rejects.toThrow("ECONNREFUSED");
    expect(await failRecordStep(input, "It doesn't open.")).toBe("It doesn't open.");
    expect(stored.failed).toHaveBeenLastCalledWith({}, input.fileId, "It doesn't open.");
  });
});

describe("readWordStep", () => {
  const file = wordFile({ body: p("The Tenant pays the rent.") + p('<w:r><w:br w:type="page"/></w:r>') + p("Signed.") });
  const word: RecordClaim = { ...claim, sha256: createHash("sha256").update(file).digest("hex"), storagePath: "w/m/f.docx" };

  beforeEach(() => {
    stored.count = 0;
    stored.pages.mockReset();
    read.mockReset().mockResolvedValue(file);
  });

  it("stores every page at once, and a retry after they were stored writes nothing", async () => {
    expect(await readWordStep(word)).toEqual({ ok: true, pageCount: 2, next: 3 });
    expect(read).toHaveBeenCalledWith("w/m/f.docx");
    expect(stored.pages).toHaveBeenCalledExactlyOnceWith({}, claim.id, [
      { pageNo: 1, text: "The Tenant pays the rent.", textSource: "layer", quality: "ok" },
      { pageNo: 2, text: "Signed.", textSource: "layer", quality: "ok" },
    ]);
    stored.count = 2;
    expect(await readWordStep(word)).toEqual({ ok: true, pageCount: 2, next: 3 });
    expect(stored.pages).toHaveBeenCalledTimes(1);
  });

  it("reads nothing that isn't the file that was filed", async () => {
    expect(await readWordStep({ ...word, sha256: "b".repeat(64) })).toEqual({ ok: false, reason: "The uploaded file doesn't match the record that was filed." });
    read.mockResolvedValue(null);
    expect(await readWordStep(word)).toEqual({ ok: false, reason: "The record wasn't found in storage. Remove it and add it again." });
    expect(stored.pages).not.toHaveBeenCalled();
  });

  it("says why a file can't be opened, without trying again", async () => {
    const bad = new TextEncoder().encode("PK but no zip");
    read.mockResolvedValue(bad);
    expect(await readWordStep({ ...word, sha256: createHash("sha256").update(bad).digest("hex") })).toEqual({
      ok: false,
      reason: "This Word file couldn't be opened. If it has a password, remove it in Word, then add it again.",
    });
  });

  it("tries again after a passing fault, and gives up on the last attempt or when storage isn't set up", async () => {
    read.mockRejectedValue(new Error("socket hang up"));
    await expect(readWordStep(word)).rejects.toThrow("socket hang up");
    meta.attempt = 4;
    expect(await readWordStep(word)).toEqual({ ok: false, reason: "Spector couldn't finish reading this record." });
    meta.attempt = 1;
    store.mockReturnValueOnce(null);
    const r = await readWordStep(word);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("storage");
  });
});

describe("claimRecordStep", () => {
  it("says which reader a record needs", async () => {
    stored.count = 0;
    stored.claimed.mockResolvedValue({ ...claim, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    expect(await claimRecordStep(input)).toMatchObject({ word: true, next: 1 });
    stored.claimed.mockResolvedValue({ ...claim, type: "image/jpeg" });
    stored.count = 50;
    expect(await claimRecordStep(input)).toMatchObject({ word: false, next: 51 });
    stored.claimed.mockResolvedValue(null);
    expect(await claimRecordStep(input)).toBeNull();
  });
});
