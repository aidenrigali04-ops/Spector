import { afterEach, describe, expect, it, vi } from "vitest";

// The route modules run outside Next and the Workflow runtime here: neither may be reached.
// `after` work waits until a test runs it: the request never waits for it.
const afterTasks: Array<() => unknown> = [];
const flushAfter = async () => {
  for (const task of afterTasks.splice(0)) await task();
};
// A made-up member isn't in the firm database: whose draft it is has its own tests (checks-firm-routes.test.ts).
vi.mock("@/server/ai/consent", () => ({ clientInDraftWhoDeclinedAi: async () => null }));
vi.mock("next/server", () => ({ connection: async () => undefined, after: (task: () => unknown) => void afterTasks.push(task) }));
const start = vi.fn();
const getRun = vi.fn();
vi.mock("workflow/api", () => ({ start, getRun }));
vi.mock("@/workflows/cite-check", () => ({ citeCheckWorkflow: {} }));

// The browser's cookies: a visitor's identity lives here (signed, httpOnly).
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

// The signed-in member. The firm database is off unless a test turns it on (fix round 1).
type TestMember = { userId: string; firmId: string; firmName: string; name: string; email: string; role: string };
let foundation = false;
let member: TestMember | null = null;
vi.mock("@/lib/member", () => ({
  foundationOn: () => foundation,
  currentMember: async () => member,
}));
const DANA: TestMember = { userId: "u-dana", firmId: "f1", firmName: "Marrow & Lisle LLP", name: "Dana Okafor", email: "d@x", role: "owner" };
const PRIYA: TestMember = { userId: "u-priya", firmId: "f1", firmName: "Marrow & Lisle LLP", name: "Priya Natarajan", email: "p@x", role: "paralegal" };

// The real store gate (`checkStoreFromEnv`), but a memory store whose calls the tests can read.
const { memoryCheckStore } = await import("@/lib/check-store/memory");
let store = memoryCheckStore();
const added = vi.fn();
/** No store for the person asking (a member or visitor with the hosted database, before checks move onto it). */
let storeMissing = false;
vi.mock("@/lib/check-store", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/check-store")>();
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const gateDir = mkdtempSync(join(tmpdir(), "spector-routes-"));
  const storeFromEnv = (env: Record<string, string | undefined>) =>
      actual.checkStoreFromEnv({ ...env, SPECTOR_DATA_DIR: undefined }, gateDir) === null
        ? null
        : {
            add: async (c: Parameters<typeof store.add>[0]) => {
              added(c);
              await store.add(c);
            },
            get: (...a: Parameters<typeof store.get>) => store.get(...a),
            list: (...a: Parameters<typeof store.list>) => store.list(...a),
            settle: (id: string, s: Parameters<typeof store.settle>[1]) => store.settle(id, s),
            reown: (from: string, to: string) => store.reown(from, to),
            delete: (id: string) => store.delete(id),
            listFinishedBefore: (iso: string) => store.listFinishedBefore(iso),
            listRunningBefore: (iso: string) => store.listRunningBefore(iso),
          };
  // These tests cover the routes over the local store, for visitors and members alike (the members here are
  // stand-ins, not firm rows). The firm database path (F6) is covered by checks-firm-routes.test.ts.
  return {
    ...actual,
    checkStoreFromEnv: storeFromEnv,
    checkStoreFor: async (env: Record<string, string | undefined>) => (storeMissing ? null : storeFromEnv(env)),
    serverCheckStore: async () => null,
    // No firm database here (it is covered by checks-firm-routes.test.ts): nothing is opened on disk.
    firmOwnsRun: async () => undefined,
  };
});

const { POST, GET: LIST } = await import("@/app/api/checks/route");
const { CHECKS_UNAVAILABLE_COPY } = await import("@/lib/check-viewer");
const { GET } = await import("@/app/api/checks/[runId]/stream/route");
const { GET: ONE, DELETE: REMOVE } = await import("@/app/api/checks/[runId]/route");
const { POST: STOP } = await import("@/app/api/checks/[runId]/stop/route");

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
  afterTasks.length = 0;
  store = memoryCheckStore();
  foundation = false;
  member = null;
  storeMissing = false;
  jar.clear();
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
    expect(Object.keys(record).sort()).toEqual(["documentName", "id", "mode", "ownerId", "pasted", "startedAt"]);
    expect(record.ownerId).toBeNull();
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
    await store.add({ id: "wrun_old", documentName: "a.pdf", pasted: false, mode: "quick", startedAt: "2026-12-06T09:00:00.000Z", ownerId: null });
    await store.add({ id: "wrun_new", documentName: "b.pdf", pasted: false, mode: "thorough", startedAt: "2026-12-06T11:00:00.000Z", ownerId: null });
    const res = await list("?limit=10");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { checks: Array<{ id: string; state: string }> };
    expect(body.checks.map((c) => c.id)).toEqual(["wrun_new", "wrun_old"]);
    expect(body.checks.every((c) => c.state === "running")).toBe(true);
  });

  it("reads one check back, settling one whose run is gone", async () => {
    checksOn();
    getRun.mockImplementation(() => ({ exists: Promise.resolve(false) }));
    await store.add({ id: "wrun_gone", documentName: "a.pdf", pasted: false, mode: "quick", startedAt: "2026-12-06T09:00:00.000Z", ownerId: null });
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

describe("members see only their own checks (firm database on)", () => {
  const stream = (runId: string) =>
    GET(new Request(`http://localhost/api/checks/${runId}/stream`), { params: Promise.resolve({ runId }) } as never);

  async function seed() {
    vi.stubEnv("SPECTOR_SESSION_SECRET", "s".repeat(40));
    checksOn();
    foundation = true;
    runningWorld();
    await store.add({ id: "wrun_dana", documentName: "dana.pdf", pasted: false, mode: "quick", startedAt: "2026-12-06T10:00:00.000Z", ownerId: DANA.userId });
    await store.add({ id: "wrun_priya", documentName: "priya.pdf", pasted: false, mode: "quick", startedAt: "2026-12-06T11:00:00.000Z", ownerId: PRIYA.userId });
    await store.add({ id: "wrun_old", documentName: "old.pdf", pasted: false, mode: "quick", startedAt: "2026-12-06T09:00:00.000Z", ownerId: null });
  }

  it("with no store for the member or visitor: 503 before any run starts or the day's slot is spent", async () => {
    await seed();
    vi.stubEnv("SPECTOR_DAILY_RUN_CAP", "1");
    storeMissing = true;
    start.mockResolvedValue({ runId: "wrun_new" });
    for (const who of [DANA, null]) {
      member = who;
      const res = await post();
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: CHECKS_UNAVAILABLE_COPY });
    }
    expect(start).not.toHaveBeenCalled();
    expect(added).not.toHaveBeenCalled();
    expect(jar.has("spector_visitor")).toBe(false);
    // The one run a day the cap allows is still there once a store is.
    storeMissing = false;
    member = DANA;
    expect((await post()).status).toBe(200);
    // Opens the local firm database for the run counter: slow under load.
  }, 90_000);

  it("lets a visitor with no cookie run a check, and sets a signed visitor cookie as it starts", async () => {
    await seed();
    start.mockResolvedValue({ runId: "wrun_new" });
    const res = await post();
    expect(res.status).toBe(200);
    expect(jar.get("spector_visitor")).toMatch(/^[\w-]+\.[\w-]+$/);
    const owner = (added.mock.calls[0]![0] as { ownerId: string }).ownerId;
    expect(owner).toMatch(/^visitor:[0-9a-f-]{36}$/);
    // The visitor id never reaches the response, the workflow's input or the cookie in the clear.
    const vid = owner.slice("visitor:".length);
    expect(await res.text()).not.toContain(vid);
    expect(JSON.stringify(start.mock.calls)).not.toContain(vid);
    expect(JSON.stringify(start.mock.calls)).not.toContain("visitor");
    expect(jar.get("spector_visitor")).not.toContain(vid);
  });

  it("with no visitor cookie yet: History is empty, and any id is not found, on every read route", async () => {
    await seed();
    const listed = await list();
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({ checks: [] });
    for (const id of ["wrun_dana", "wrun_old", "wrun_nope"]) {
      expect((await one(id)).status).toBe(404);
      expect((await stream(id)).status).toBe(404);
    }
    expect(getRun).not.toHaveBeenCalled();
    expect(jar.size).toBe(0);
  });

  it("a visitor sees only their own checks; a second visitor and every member see none of them", async () => {
    await seed();
    start.mockResolvedValue({ runId: "wrun_v1" });
    expect((await post()).status).toBe(200);
    const visitor1 = jar.get("spector_visitor")!;

    // Visitor 1: their check only; never a member's or an ownerless one.
    expect(((await (await list()).json()) as { checks: Array<{ id: string }> }).checks.map((c) => c.id)).toEqual(["wrun_v1"]);
    expect((await one("wrun_v1")).status).toBe(200);
    expect((await stream("wrun_v1")).status).not.toBe(404);
    for (const id of ["wrun_dana", "wrun_priya", "wrun_old"]) {
      expect((await one(id)).status).toBe(404);
      expect((await stream(id)).status).toBe(404);
    }

    // Visitor 2 (another browser): starts their own, and can't see visitor 1's.
    jar.clear();
    start.mockResolvedValue({ runId: "wrun_v2" });
    expect((await post()).status).toBe(200);
    expect(jar.get("spector_visitor")).not.toBe(visitor1);
    expect(((await (await list()).json()) as { checks: Array<{ id: string }> }).checks.map((c) => c.id)).toEqual(["wrun_v2"]);
    expect((await one("wrun_v1")).status).toBe(404);
    expect((await stream("wrun_v1")).status).toBe(404);

    // A member, even the firm's owner, never sees a visitor's check (the cookie is ignored once signed in).
    for (const m of [DANA, PRIYA]) {
      member = m;
      jar.set("spector_visitor", visitor1);
      const ids = ((await (await list()).json()) as { checks: Array<{ id: string }> }).checks.map((c) => c.id);
      expect(ids).not.toContain("wrun_v1");
      expect(ids).not.toContain("wrun_v2");
      expect((await one("wrun_v1")).status).toBe(404);
      expect((await stream("wrun_v1")).status).toBe(404);
    }
  });

  it("counts a forged or wrongly signed visitor cookie as no cookie", async () => {
    await seed();
    start.mockResolvedValue({ runId: "wrun_v1" });
    await post();
    const real = jar.get("spector_visitor")!;
    const [payload, sig] = real.split(".");
    const forged = [`${payload}x.${sig}`, `${payload}.${sig}x`, "not-a-token", `${payload}.`];
    for (const value of forged) {
      jar.set("spector_visitor", value);
      expect(await (await list()).json()).toEqual({ checks: [] });
      expect((await one("wrun_v1")).status).toBe(404);
      expect((await stream("wrun_v1")).status).toBe(404);
    }
  });

  it("never sends a visitor's owner id to the browser", async () => {
    await seed();
    start.mockResolvedValue({ runId: "wrun_v1" });
    await post();
    const bodies = [await (await list()).text(), await (await one("wrun_v1")).text()];
    for (const body of bodies) {
      expect(body).not.toContain("ownerId");
      expect(body).not.toContain("visitor");
    }
  });

  it("records the member who started a check as its owner", async () => {
    await seed();
    member = PRIYA;
    start.mockResolvedValue({ runId: "wrun_new" });
    const res = await post();
    expect(res.status).toBe(200);
    expect((added.mock.calls[0]![0] as { ownerId: string }).ownerId).toBe(PRIYA.userId);
  });

  it("Priya cannot list, open or stream Dana's check; another member's id reads exactly like a missing one", async () => {
    await seed();
    member = PRIYA;
    const listed = (await (await list()).json()) as { checks: Array<{ id: string }> };
    expect(listed.checks.map((c) => c.id)).toEqual(["wrun_priya"]);

    const theirs = await one("wrun_dana");
    const missing = await one("wrun_nope");
    expect(theirs.status).toBe(missing.status);
    expect(await theirs.json()).toEqual(await missing.json());

    const theirStream = await stream("wrun_dana");
    const missingStream = await stream("wrun_nope");
    expect(theirStream.status).toBe(404);
    expect(theirStream.status).toBe(missingStream.status);
    expect(await theirStream.json()).toEqual(await missingStream.json());
    // The world was never asked about Dana's run.
    expect(getRun).not.toHaveBeenCalledWith("wrun_dana");
  });

  it("shows an ownerless (older) check only to the firm's owner account", async () => {
    await seed();
    member = DANA;
    const listed = (await (await list()).json()) as { checks: Array<{ id: string }> };
    expect(listed.checks.map((c) => c.id)).toEqual(["wrun_dana", "wrun_old"]);
    expect((await one("wrun_old")).status).toBe(200);
    member = PRIYA;
    expect((await one("wrun_old")).status).toBe(404);
  });

  it("never sends ownerId to the browser", async () => {
    await seed();
    member = DANA;
    const bodies = [await (await list()).text(), await (await one("wrun_dana")).text()];
    for (const body of bodies) {
      expect(body).not.toContain("ownerId");
      expect(body).not.toContain(DANA.userId);
    }
    foundation = false;
    expect(await (await list()).text()).not.toContain("ownerId");
  });
});

describe("deleting a check", () => {
  const remove = (runId: string) =>
    REMOVE(new Request(`http://localhost/api/checks/${runId}`, { method: "DELETE" }), { params: Promise.resolve({ runId }) } as never);
  const zero = { Verified: 0, "Needs review": 0, "Not found": 0, Mismatch: 0, Unchecked: 0, "Not finished": 0 };

  /** A world that has every run, finished unless `status` says otherwise; `deleted` records the data removals. */
  const deleted: string[] = [];
  function world(status = "completed", outcome: string = "deleted") {
    deleted.length = 0;
    getRun.mockImplementation((id: string) => ({
      exists: Promise.resolve(true),
      status: Promise.resolve(status),
      delete: async () => {
        deleted.push(id);
        return { outcome };
      },
    }));
  }
  async function add(id: string, ownerId: string | null, startedAt = new Date().toISOString(), settled = true) {
    await store.add({ id, documentName: `${id}.pdf`, pasted: false, mode: "quick", startedAt, ownerId });
    if (settled) await store.settle(id, { state: "finished", finishedAt: startedAt, counts: zero, summary: "" });
  }

  it("is refused where the other check routes are: production with no durable counter, and checks off", async () => {
    world();
    await add("wrun_1", null);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("SPECTOR_CHECKS_ENABLED", "true");
    vi.stubEnv("SPECTOR_VERIFY_URL", "http://127.0.0.1:8787");
    expect((await remove("wrun_1")).status).toBe(404);
    vi.unstubAllEnvs();
    vi.stubEnv("SPECTOR_CHECKS_ENABLED", "false");
    expect((await remove("wrun_1")).status).toBe(404);
    expect(deleted).toEqual([]);
    expect(await store.get("wrun_1")).not.toBeNull();
  });

  it("answers 204 for a finished check, removing its run data and its row", async () => {
    checksOn();
    world();
    await add("wrun_1", null);
    const res = await remove("wrun_1");
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(deleted).toEqual(["wrun_1"]);
    expect(await store.get("wrun_1")).toBeNull();
    expect((await one("wrun_1")).status).toBe(404);
  });

  it("answers 404 for an unknown id, and for an id that isn't one", async () => {
    checksOn();
    world();
    const res = await remove("wrun_nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "This check wasn't found." });
    expect((await remove("bad id!")).status).toBe(404);
    expect(deleted).toEqual([]);
  });

  it("answers 409 for a running check and removes nothing", async () => {
    checksOn();
    world("running");
    await add("wrun_r", null, new Date().toISOString(), false);
    const res = await remove("wrun_r");
    expect(res.status).toBe(409);
    expect(deleted).toEqual([]);
    expect(await store.get("wrun_r")).not.toBeNull();
  });

  it("keeps the row and says so when the run's data can't be removed", async () => {
    checksOn();
    world("completed", "failed");
    await add("wrun_1", null);
    const res = await remove("wrun_1");
    expect(res.status).toBe(503);
    expect(await store.get("wrun_1")).not.toBeNull();
    expect(JSON.stringify(await res.json())).not.toMatch(/anthropic|claude|openai|gpt/i);
  });

  async function seed() {
    vi.stubEnv("SPECTOR_SESSION_SECRET", "s".repeat(40));
    checksOn();
    foundation = true;
    world();
    await add("wrun_dana", DANA.userId);
    await add("wrun_priya", PRIYA.userId);
    await add("wrun_old", null);
  }

  it("a visitor cannot delete a member's or an ownerless check: it reads exactly like an unknown id", async () => {
    await seed();
    // No cookie yet.
    const missing = await remove("wrun_nope");
    for (const id of ["wrun_dana", "wrun_old"]) {
      const res = await remove(id);
      expect(res.status).toBe(missing.status);
      expect(await res.json()).toEqual(await missing.clone().json());
    }
    // A visitor with a cookie and a check of their own.
    start.mockResolvedValue({ runId: "wrun_v1" });
    await post();
    for (const id of ["wrun_dana", "wrun_priya", "wrun_old"]) {
      const res = await remove(id);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "This check wasn't found." });
      expect(await store.get(id)).not.toBeNull();
    }
    expect(deleted).toEqual([]);
    // Their own check, once it has finished, goes.
    await store.settle("wrun_v1", { state: "finished", finishedAt: new Date().toISOString(), counts: zero, summary: "" });
    expect((await remove("wrun_v1")).status).toBe(204);
    expect(deleted).toEqual(["wrun_v1"]);
  });

  it("a member cannot delete another member's check, or a visitor's; the firm's owner may delete ownerless ones", async () => {
    await seed();
    start.mockResolvedValue({ runId: "wrun_v1" });
    await post();
    const visitorCookie = jar.get("spector_visitor")!;
    await store.settle("wrun_v1", { state: "finished", finishedAt: new Date().toISOString(), counts: zero, summary: "" });

    member = PRIYA;
    jar.set("spector_visitor", visitorCookie);
    const missing = await remove("wrun_nope");
    for (const id of ["wrun_dana", "wrun_v1", "wrun_old"]) {
      const res = await remove(id);
      expect(res.status).toBe(missing.status);
      expect(await res.json()).toEqual(await missing.clone().json());
      expect(await store.get(id)).not.toBeNull();
    }
    expect(deleted).toEqual([]);

    expect((await remove("wrun_priya")).status).toBe(204);
    member = DANA;
    expect((await remove("wrun_old")).status).toBe(204);
    expect(await store.get("wrun_v1")).not.toBeNull();
    expect(deleted).toEqual(["wrun_priya", "wrun_old"]);
  });
});

describe("retention on the routes", () => {
  const zero = { Verified: 0, "Needs review": 0, "Not found": 0, Mismatch: 0, Unchecked: 0, "Not finished": 0 };
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

  async function aged() {
    const removed: string[] = [];
    getRun.mockImplementation((id: string) => ({
      exists: Promise.resolve(true),
      status: Promise.resolve("running"),
      delete: async () => {
        removed.push(id);
        return { outcome: "deleted" };
      },
    }));
    for (const [id, days] of [["wrun_31", 31], ["wrun_29", 29]] as const) {
      await store.add({ id, documentName: `${id}.pdf`, pasted: false, mode: "quick", startedAt: daysAgo(days), ownerId: null });
      await store.settle(id, { state: "finished", finishedAt: daysAgo(days), counts: zero, summary: "" });
    }
    return removed;
  }

  it("listing History schedules the purge after the answer: the list is not held up, then 31-day-old checks go", async () => {
    checksOn();
    const removed = await aged();
    const ids = ((await (await list()).json()) as { checks: Array<{ id: string }> }).checks.map((c) => c.id);
    expect(ids).toEqual(["wrun_29", "wrun_31"]);
    expect(removed).toEqual([]);
    await flushAfter();
    expect(removed).toEqual(["wrun_31"]);
    expect(await store.get("wrun_31")).toBeNull();
    expect(await store.get("wrun_29")).not.toBeNull();
  });

  it("starting a check schedules the purge too, and SPECTOR_RETENTION_DAYS moves the window", async () => {
    checksOn();
    vi.stubEnv("SPECTOR_RETENTION_DAYS", "7");
    const removed = await aged();
    start.mockResolvedValue({ runId: "wrun_new" });
    expect((await post()).status).toBe(200);
    expect(removed).toEqual([]);
    await flushAfter();
    expect(removed.sort()).toEqual(["wrun_29", "wrun_31"]);
    expect(await store.get("wrun_new")).not.toBeNull();
  });

  it("a purge that fails never reaches the request or the next one", async () => {
    checksOn();
    await aged();
    store.listFinishedBefore = async () => {
      throw new Error("db gone");
    };
    expect((await list()).status).toBe(200);
    await expect(flushAfter()).resolves.toBeUndefined();
  });
});

describe("deleting a check whose run store can't be read", () => {
  it("answers 503, not 409, for a stale running row; the row stays", async () => {
    checksOn();
    getRun.mockImplementation(() => ({
      get exists() {
        return Promise.reject(new Error("unreadable"));
      },
      get status() {
        return Promise.reject(new Error("unreadable"));
      },
    }));
    await store.add({ id: "wrun_u", documentName: "u.pdf", pasted: false, mode: "quick", startedAt: new Date().toISOString(), ownerId: null });
    const res = await REMOVE(new Request("http://localhost/api/checks/wrun_u", { method: "DELETE" }), { params: Promise.resolve({ runId: "wrun_u" }) } as never);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "This check couldn't be deleted. Please try again." });
    expect(await store.get("wrun_u")).not.toBeNull();
  });

  it("answers 503 and keeps the row when the world has no such run and no other run shows it is the right store", async () => {
    checksOn();
    getRun.mockImplementation(() => ({
      exists: Promise.resolve(false),
      get status() {
        return Promise.reject(new Error("unreadable"));
      },
    }));
    await store.add({ id: "wrun_g", documentName: "g.pdf", pasted: false, mode: "quick", startedAt: new Date().toISOString(), ownerId: null });
    await store.settle("wrun_g", { state: "finished", finishedAt: new Date().toISOString(), counts: { Verified: 0, "Needs review": 0, "Not found": 0, Mismatch: 0, Unchecked: 0, "Not finished": 0 }, summary: "" });
    const res = await REMOVE(new Request("http://localhost/api/checks/wrun_g", { method: "DELETE" }), { params: Promise.resolve({ runId: "wrun_g" }) } as never);
    expect(res.status).toBe(503);
    expect(await store.get("wrun_g")).not.toBeNull();
  });
});

describe("stopping a check", () => {
  const zero = { Verified: 0, "Needs review": 0, "Not found": 0, Mismatch: 0, Unchecked: 0, "Not finished": 0 };
  const stop = (runId: string) =>
    STOP(new Request(`http://localhost/api/checks/${runId}/stop`, { method: "POST" }), { params: Promise.resolve({ runId }) } as never);
  const streamOf = (runId: string) =>
    GET(new Request(`http://localhost/api/checks/${runId}/stream`), { params: Promise.resolve({ runId }) } as never);

  /** A world with every run in `status`; cancelling moves it to cancelled. `cancels` records each cancel. */
  const cancels: Array<{ id: string; options: unknown }> = [];
  let statuses = new Map<string, string>();
  function world(status = "running", opts: { cancelFails?: boolean } = {}) {
    cancels.length = 0;
    statuses = new Map();
    getRun.mockImplementation((id: string) => ({
      exists: Promise.resolve(true),
      get status() {
        return Promise.resolve(statuses.get(id) ?? status);
      },
      get completedAt() {
        return Promise.resolve(new Date("2026-12-06T10:05:00.000Z"));
      },
      getReadable: () =>
        Object.assign(
          new ReadableStream({
            start(c) {
              c.enqueue(JSON.stringify({ runId: id, seq: 0, at: "2026-12-06T10:00:00.000Z", type: "step_started", step: "look_up" }));
              c.close();
            },
          }),
          { getTailIndex: async () => 0 },
        ),
      cancel: async (options: unknown) => {
        cancels.push({ id, options });
        if (opts.cancelFails) throw new Error("the world is down");
        statuses.set(id, "cancelled");
      },
    }));
  }
  async function add(id: string, ownerId: string | null) {
    await store.add({ id, documentName: `${id}.pdf`, pasted: false, mode: "quick", startedAt: new Date().toISOString(), ownerId });
  }

  it("is refused where the other check routes are: production with no durable counter, and checks off", async () => {
    world();
    await add("wrun_1", null);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("SPECTOR_CHECKS_ENABLED", "true");
    vi.stubEnv("SPECTOR_VERIFY_URL", "http://127.0.0.1:8787");
    expect((await stop("wrun_1")).status).toBe(404);
    vi.unstubAllEnvs();
    vi.stubEnv("SPECTOR_CHECKS_ENABLED", "false");
    expect((await stop("wrun_1")).status).toBe(404);
    expect(cancels).toEqual([]);
    expect((await store.get("wrun_1"))?.state).toBe("running");
  });

  it("answers 404 on Vercel, where there is no store", async () => {
    checksOn();
    vi.stubEnv("VERCEL", "1");
    world();
    expect((await stop("wrun_1")).status).toBe(404);
    expect(cancels).toEqual([]);
  });

  it("cancels the run with the reason, settles the check as stopped and answers { state: \"stopped\" }", async () => {
    checksOn();
    world();
    await add("wrun_1", null);
    const res = await stop("wrun_1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ state: "stopped" });
    expect(cancels).toEqual([{ id: "wrun_1", options: { cancelReason: "Stopped in Spector" } }]);
    // Dated by the run's completedAt, the time its stream's run_stopped carries.
    expect(await store.get("wrun_1")).toMatchObject({ state: "stopped", finishedAt: "2026-12-06T10:05:00.000Z" });
    expect(((await (await one("wrun_1")).json()) as { check: { state: string } }).check.state).toBe("stopped");
  });

  it("stops once: a second stop answers 409 and cancels nothing more", async () => {
    checksOn();
    world();
    await add("wrun_1", null);
    expect((await stop("wrun_1")).status).toBe(200);
    const again = await stop("wrun_1");
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "This check has already finished." });
    expect(cancels).toHaveLength(1);
  });

  it("answers 409 for a check whose run has finished, and cancels nothing", async () => {
    checksOn();
    world("completed");
    await add("wrun_1", null);
    const res = await stop("wrun_1");
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "This check has already finished." });
    expect(cancels).toEqual([]);
    await store.settle("wrun_1", { state: "finished", finishedAt: new Date().toISOString(), counts: zero, summary: "" });
    expect((await stop("wrun_1")).status).toBe(409);
    expect(cancels).toEqual([]);
  });

  it("answers 404 for an unknown id, and for an id that isn't one", async () => {
    checksOn();
    world();
    const res = await stop("wrun_nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "This check wasn't found." });
    expect((await stop("bad id!")).status).toBe(404);
    expect(cancels).toEqual([]);
  });

  it("answers 503 when the run couldn't be cancelled, leaving the check running, with no provider names", async () => {
    checksOn();
    world("running", { cancelFails: true });
    await add("wrun_1", null);
    const res = await stop("wrun_1");
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({ error: "Spector couldn't stop the check. Please try again." });
    expect(JSON.stringify(body)).not.toMatch(/anthropic|claude|gemini|openai|gpt|world is down/i);
    expect((await store.get("wrun_1"))?.state).toBe("running");
  });

  it("the stream of a stopped check ends with run_stopped, and a resume past it answers 204", async () => {
    checksOn();
    world();
    await add("wrun_1", null);
    await stop("wrun_1");
    const res = await streamOf("wrun_1");
    expect(res.status).toBe(200);
    const frames = (await res.text()).split("\n\n").filter(Boolean);
    expect(frames).toHaveLength(2);
    expect(JSON.parse(/^data: (.*)$/m.exec(frames[1]!)![1]!)).toEqual({
      runId: "wrun_1",
      seq: 1,
      at: "2026-12-06T10:05:00.000Z",
      type: "run_stopped",
    });
    const past = await GET(new Request("http://localhost/api/checks/wrun_1/stream?from=2"), { params: Promise.resolve({ runId: "wrun_1" }) } as never);
    expect(past.status).toBe(204);
  });

  async function seed() {
    vi.stubEnv("SPECTOR_SESSION_SECRET", "s".repeat(40));
    checksOn();
    foundation = true;
    world();
    await add("wrun_dana", DANA.userId);
    await add("wrun_priya", PRIYA.userId);
    await add("wrun_old", null);
  }

  it("a visitor cannot stop a member's or an ownerless check: it reads exactly like an unknown id", async () => {
    await seed();
    // No cookie yet.
    const missing = await stop("wrun_nope");
    for (const id of ["wrun_dana", "wrun_old"]) {
      const res = await stop(id);
      expect(res.status).toBe(missing.status);
      expect(await res.json()).toEqual(await missing.clone().json());
    }
    // A visitor with a cookie and a check of their own.
    start.mockResolvedValue({ runId: "wrun_v1" });
    await post();
    for (const id of ["wrun_dana", "wrun_priya", "wrun_old"]) {
      const res = await stop(id);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "This check wasn't found." });
      expect((await store.get(id))?.state).toBe("running");
    }
    expect(cancels).toEqual([]);
    // Their own check stops.
    expect((await stop("wrun_v1")).status).toBe(200);
    expect(cancels.map((c) => c.id)).toEqual(["wrun_v1"]);
  });

  it("a member cannot stop another member's check, or a visitor's; the firm's owner may stop ownerless ones", async () => {
    await seed();
    start.mockResolvedValue({ runId: "wrun_v1" });
    await post();
    const visitorCookie = jar.get("spector_visitor")!;

    member = PRIYA;
    jar.set("spector_visitor", visitorCookie);
    const missing = await stop("wrun_nope");
    for (const id of ["wrun_dana", "wrun_v1", "wrun_old"]) {
      const res = await stop(id);
      expect(res.status).toBe(missing.status);
      expect(await res.json()).toEqual(await missing.clone().json());
      expect((await store.get(id))?.state).toBe("running");
    }
    expect(cancels).toEqual([]);

    expect((await stop("wrun_priya")).status).toBe(200);
    member = DANA;
    expect((await stop("wrun_old")).status).toBe(200);
    expect((await store.get("wrun_v1"))?.state).toBe("running");
    expect(cancels.map((c) => c.id)).toEqual(["wrun_priya", "wrun_old"]);
  });
});
