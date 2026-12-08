import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { FIXED_ROLES, type CiteCheckDeps } from "@spector/brain";
import { addCheckRun, listWork, openLocalDb, SEED, seedLocalFirm, type LocalDb, type SpectorDb } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { RunContext } from "./orchestrate";

/**
 * A workflow step writes its AI work-log rows before it returns, in a process that has never opened the
 * database before (the step opens it through `localDbFromEnv`), and a hung write delays it only by the bound.
 */

vi.mock("workflow", () => ({ getStepMetadata: () => ({ attempt: 1, maxAttempts: 3 }), getWritable: () => undefined }));
vi.mock("workflow/api", () => ({ getRun: () => ({ status: Promise.resolve("running") }) }));
let dbForSteps: SpectorDb | null = null;
const opened = vi.fn();
vi.mock("@/lib/local-db", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/local-db")>();
  return {
    ...actual,
    localDbFromEnv: async (env: Record<string, string | undefined>) => {
      opened();
      return actual.localDbOn(env) ? dbForSteps : null;
    },
  };
});
// The find stage makes one model call through the step's deps, so the step's own logging is what is tested.
vi.mock("@spector/brain", async (importActual) => {
  const actual = await importActual<typeof import("@spector/brain")>();
  return {
    ...actual,
    stageFind: async (_emitter: unknown, _text: string, deps: CiteCheckDeps) => {
      await deps.model.generate({
        binding: FIXED_ROLES.treatmentClassifier,
        system: [],
        user: "x",
        schema: z.any(),
        context: { purpose: "treatment_classify" },
      });
      return [];
    },
  };
});

const { findStep } = await import("./steps");
const { WORK_LOG_FLUSH_MS } = await import("@/lib/work-log");

let db: LocalDb;
const sam = { userId: SEED.people.sam, firmId: SEED.firmId };
const ctx = (runId: string) =>
  ({ runId, mode: "quick", spectorModel: "fyse", maxCitations: 10, treatmentWaitCapSeconds: 0, today: "2026-12-07" }) as RunContext;

beforeAll(async () => {
  db = await openLocalDb(join(mkdtempSync(join(tmpdir(), "spector-steps-")), "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
}, 120_000);

afterAll(async () => {
  await db?.close();
});

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  vi.stubEnv("SPECTOR_VERIFY_URL", "http://127.0.0.1:8787");
  dbForSteps = db;
  opened.mockClear();
});

afterEach(() => vi.unstubAllEnvs());

describe("a workflow step's work log", () => {
  it("in a fresh process, the step opens the database itself and its rows are there when it returns", async () => {
    await addCheckRun(db, sam, { runRef: "wrun_step", documentName: "a.pdf", pasted: false, mode: "quick", startedAt: "2026-12-07T09:00:00.000Z" });
    const r = await findStep(ctx("wrun_step"), 0, "text");
    expect(r.ok).toBe(true);
    expect(opened).toHaveBeenCalled();
    const rows = (await listWork(db, sam, { limit: 500 })).filter((x) => x.runId === "wrun_step");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ purpose: "treatment_classify", costUsd: 0, outcome: "ok" });
  }, 60_000);

  it("a write that hangs delays the step by no more than the bound, and the step still succeeds", async () => {
    await addCheckRun(db, sam, { runRef: "wrun_hang", documentName: "h.pdf", pasted: false, mode: "quick", startedAt: "2026-12-07T09:00:00.000Z" });
    // The author look-up (the first server call) answers; the write never does, and never holds the database.
    let serverCalls = 0;
    dbForSteps = {
      asMember: db.asMember,
      asServer: (fn) => (++serverCalls === 1 ? db.asServer(fn) : new Promise(() => undefined)),
      close: async () => undefined,
    } as SpectorDb;
    const t = Date.now();
    const r = await findStep(ctx("wrun_hang"), 0, "text");
    const took = Date.now() - t;
    expect(r.ok).toBe(true);
    expect(took).toBeGreaterThanOrEqual(WORK_LOG_FLUSH_MS - 50);
    expect(took).toBeLessThan(WORK_LOG_FLUSH_MS + 3_000);
  }, 60_000);
});
