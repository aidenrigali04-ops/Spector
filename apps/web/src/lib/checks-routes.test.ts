import { afterEach, describe, expect, it, vi } from "vitest";

// The route modules run outside Next and the Workflow runtime here: neither may be reached.
vi.mock("next/server", () => ({ connection: async () => undefined }));
const start = vi.fn();
const getRun = vi.fn();
vi.mock("workflow/api", () => ({ start, getRun }));
vi.mock("@/workflows/cite-check", () => ({ citeCheckWorkflow: {} }));

// The real store gate (`checkStoreFromEnv`), but a memory store whose calls the tests can read.
const { memoryCheckStore } = await import("@/lib/check-store/memory");
let store = memoryCheckStore();
const added = vi.fn();
vi.mock("@/lib/check-store", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/check-store")>();
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const gateDir = mkdtempSync(join(tmpdir(), "spector-routes-"));
  return {
    ...actual,
    checkStoreFromEnv: (env: Record<string, string | undefined>) =>
      actual.checkStoreFromEnv({ ...env, SPECTOR_DATA_DIR: undefined }, gateDir) === null
        ? null
        : {
            add: async (c: Parameters<typeof store.add>[0]) => {
              added(c);
              await store.add(c);
            },
            get: (id: string) => store.get(id),
            list: (o?: { limit?: number }) => store.list(o),
            settle: (id: string, s: Parameters<typeof store.settle>[1]) => store.settle(id, s),
          },
  };
});

const { POST, GET: LIST } = await import("@/app/api/checks/route");
const { GET } = await import("@/app/api/checks/[runId]/stream/route");
const { GET: ONE } = await import("@/app/api/checks/[runId]/route");

const post = () =>
  POST(
    new Request("http://localhost/api/checks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "See 347 U.S. 483." }),
    }),
  );
const get = () =>
  GET(new Request("http://localhost/api/checks/wrun_1/stream"), {
    params: Promise.resolve({ runId: "wrun_1" }),
  } as never);

afterEach(() => {
  vi.unstubAllEnvs();
  start.mockReset();
  getRun.mockReset();
  added.mockReset();
  store = memoryCheckStore();
});

describe("production gate", () => {
  it("production + flag on + no durable run counter: both routes answer 404 and nothing starts", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("SPECTOR_CHECKS_ENABLED", "true");
    vi.stubEnv("SPECTOR_VERIFY_URL", "http://127.0.0.1:8787");
    expect((await post()).status).toBe(404);
    expect((await get()).status).toBe(404);
    expect(start).not.toHaveBeenCalled();
    expect(getRun).not.toHaveBeenCalled();
  });

  it("flag off: both routes answer 404", async () => {
    vi.stubEnv("SPECTOR_CHECKS_ENABLED", "false");
    expect((await post()).status).toBe(404);
    expect((await get()).status).toBe(404);
  });

  it("preview with the flag on reaches the run lookup", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("SPECTOR_CHECKS_ENABLED", "true");
    getRun.mockReturnValue({ exists: Promise.resolve(false) });
    const res = await get();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "This check wasn't found." });
    expect(getRun).toHaveBeenCalledWith("wrun_1");
  });
});

const POSTED = "See 347 U.S. 483. A distinctive sentence that must never be stored.";
const list = (query = "") => LIST(new Request(`http://localhost/api/checks${query}`));
const one = (runId: string) =>
  ONE(new Request(`http://localhost/api/checks/${runId}`), { params: Promise.resolve({ runId }) } as never);

function checksOn() {
  vi.stubEnv("SPECTOR_CHECKS_ENABLED", "true");
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  vi.stubEnv("SPECTOR_VERIFY_URL", "http://127.0.0.1:8787");
  vi.stubEnv("VERCEL", "");
}

/** A world where every run is still going. */
const runningWorld = () => getRun.mockImplementation(() => ({ exists: Promise.resolve(true), status: Promise.resolve("running") }));

describe("recording checks", () => {
  it("a start stores the NewCheck keys only, and never the posted text", async () => {
    checksOn();
    start.mockResolvedValue({ runId: "wrun_new" });
    const res = await POST(
      new Request("http://localhost/api/checks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: POSTED, mode: "thorough" }),
      }),
    );
    expect(res.status).toBe(200);
    expect(added).toHaveBeenCalledTimes(1);
    const record = added.mock.calls[0]![0] as Record<string, unknown>;
    expect(Object.keys(record).sort()).toEqual(["documentName", "id", "mode", "pasted", "startedAt"]);
    expect(record).toMatchObject({ id: "wrun_new", documentName: "Pasted text", pasted: true, mode: "thorough" });
    expect(JSON.stringify(record)).not.toContain("distinctive sentence");
    expect(JSON.stringify(record)).not.toContain("347 U.S.");
  });

  it("a store error never fails the start", async () => {
    checksOn();
    start.mockResolvedValue({ runId: "wrun_new" });
    added.mockImplementation(() => {
      throw new Error("disk full");
    });
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ runId: "wrun_new" });
  });

  it("lists checks newest first, reconciled", async () => {
    checksOn();
    runningWorld();
    await store.add({ id: "wrun_old", documentName: "a.pdf", pasted: false, mode: "quick", startedAt: "2026-12-06T09:00:00.000Z" });
    await store.add({ id: "wrun_new", documentName: "b.pdf", pasted: false, mode: "thorough", startedAt: "2026-12-06T11:00:00.000Z" });
    const res = await list("?limit=10");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { checks: Array<{ id: string; state: string }> };
    expect(body.checks.map((c) => c.id)).toEqual(["wrun_new", "wrun_old"]);
    expect(body.checks.every((c) => c.state === "running")).toBe(true);
  });

  it("reads one check back, settling one whose run is gone", async () => {
    checksOn();
    getRun.mockImplementation(() => ({ exists: Promise.resolve(false) }));
    await store.add({ id: "wrun_gone", documentName: "a.pdf", pasted: false, mode: "quick", startedAt: "2026-12-06T09:00:00.000Z" });
    const res = await one("wrun_gone");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { check: { state: string } }).check.state).toBe("not_finished");
  });

  it("an unknown id is 404 with the not-found copy", async () => {
    checksOn();
    const res = await one("wrun_nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "This check wasn't found." });
  });

  it("answers 404 when checks are off", async () => {
    vi.stubEnv("SPECTOR_CHECKS_ENABLED", "false");
    expect((await list()).status).toBe(404);
    expect((await one("wrun_1")).status).toBe(404);
  });

  it("answers 404 on Vercel, where there is no store", async () => {
    checksOn();
    vi.stubEnv("VERCEL", "1");
    const res = await list();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
    expect((await one("wrun_1")).status).toBe(404);
  });
});
