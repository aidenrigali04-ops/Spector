import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  listActivity,
  memberOf,
  openLocalDb,
  SEED,
  seedLocalFirm,
  type LocalDb,
  type MemberRow,
} from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * F6: checks in the firm database, behind the wall, on every check route, with the real migrations, seed and
 * row-level security. A member's checks live in the firm database; a visitor's stay in the local store.
 * Priya is walled off from Ridgeway: Sam's Ridgeway check answers her exactly like an unknown id.
 */

const afterTasks: Array<() => unknown> = [];
vi.mock("next/server", () => ({
  connection: async () => undefined,
  after: (task: () => unknown) => void afterTasks.push(task),
}));
const start = vi.fn();
const getRun = vi.fn();
vi.mock("workflow/api", () => ({ start, getRun }));
vi.mock("@/workflows/cite-check", () => ({ citeCheckWorkflow: {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

// The signed-in member; the firm database is the real one on a fresh folder.
let member: MemberRow | null = null;
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return {
    ...actual,
    // A signed-in member is read from the firm database, so a broken one fails here as it does for real.
    currentMember: async () => {
      if (dbBroken && member) throw new Error("the firm database is locked");
      return actual.foundationOn(process.env) ? member : null;
    },
    requireMember: async () => {
      if (!member) throw new Error("redirect:/sign-in");
      return member;
    },
  };
});
// A store whose `add` fails (a pg error carrying user text), to prove a start that can't be recorded is undone.
let addFails = false;
vi.mock("@/lib/check-access", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/check-access")>();
  return {
    ...actual,
    storeForAccess: async (...args: Parameters<typeof actual.storeForAccess>) => {
      const store = await actual.storeForAccess(...args);
      if (!store || !addFails) return store;
      return new Proxy(store, {
        get: (t, k) =>
          k === "add"
            ? async () => Promise.reject(new Error("duplicate key: Ridgeway memo.pdf"))
            : (Reflect.get(t, k) as unknown),
      });
    },
  };
});
let db: LocalDb;
let dbBroken = false;
vi.mock("@/lib/local-db", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/local-db")>();
  return {
    ...actual,
    localDbFromEnv: async (env: Record<string, string | undefined>) => {
      if (dbBroken) throw new Error("the firm database is locked");
      return actual.localDbOn(env) ? db : null;
    },
  };
});

// The hosted firm database (SPECTOR_DATABASE_URL set), played by the same local database: nothing connects out.
const HOSTED = "postgresql://db.invalid:6543/postgres";
vi.mock("@/lib/db", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/db")>();
  return {
    ...actual,
    firmDbFromEnv: async (env: Record<string, string | undefined> = process.env, cwd?: string) => {
      if (!env.SPECTOR_DATABASE_URL?.trim()) return actual.firmDbFromEnv(env, cwd);
      if (dbBroken) throw new Error("the firm database is locked");
      return db;
    },
  };
});

const { POST, GET: LIST } = await import("@/app/api/checks/route");
const { GET: STREAM } = await import("@/app/api/checks/[runId]/stream/route");
const { GET: ONE, DELETE: REMOVE } = await import("@/app/api/checks/[runId]/route");
const { POST: STOP } = await import("@/app/api/checks/[runId]/stop/route");
const { fileCheckAction, filingTargets } = await import("@/app/(paper)/(app)/checks/actions");
const { checkAccessTo } = await import("./check-access");
const { CHECKS_UNAVAILABLE_COPY } = await import("./check-viewer");
const { checkStoreFor, checkStoreFromEnv, moveVisitorChecks } = await import("./check-store");
const { matterChecks } = await import("./matter-checks");
const { FILE_NOT_FOUND_COPY, FILE_NOT_YOURS_COPY } = await import("./check-filing");

let dana: MemberRow;
let sam: MemberRow;
let priya: MemberRow;
let dataDir: string;
const ridgeway = SEED.matters.ridgewayAcquisition;
const dispute = SEED.matters.contractDispute;
const UNKNOWN = { error: "This check wasn't found." };

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "spector-f6-"));
  dataDir = join(dir, "data");
  db = await openLocalDb(
    join(dir, "db"),
    resolve(process.cwd(), "..", "..", "supabase", "migrations"),
  );
  await seedLocalFirm(db);
  dana = (await memberOf(db, SEED.people.dana, SEED.firmId))!;
  sam = (await memberOf(db, SEED.people.sam, SEED.firmId))!;
  priya = (await memberOf(db, SEED.people.priya, SEED.firmId))!;
}, 120_000);

afterAll(async () => {
  await db?.close();
});

function checksOn() {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("SPECTOR_CHECKS_ENABLED", "true");
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  vi.stubEnv("SPECTOR_VERIFY_URL", "http://127.0.0.1:8787");
  vi.stubEnv("SPECTOR_DATA_DIR", dataDir);
  vi.stubEnv("VERCEL", "");
}

beforeEach(() => {
  checksOn();
  member = null;
  jar.clear();
  afterTasks.length = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
  start.mockReset();
  getRun.mockReset();
});

/** A world where each run is in `status` (running by default); cancelling moves it to cancelled. */
const statuses = new Map<string, string>();
const removed: string[] = [];
const cancelled: string[] = [];
function world(status = "running") {
  statuses.clear();
  removed.length = 0;
  cancelled.length = 0;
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
            c.enqueue(
              JSON.stringify({
                runId: id,
                seq: 0,
                at: "2026-12-06T10:00:00.000Z",
                type: "step_started",
                step: "look_up",
              }),
            );
            c.close();
          },
        }),
        { getTailIndex: async () => 0 },
      ),
    cancel: async () => {
      cancelled.push(id);
      statuses.set(id, "cancelled");
    },
    delete: async () => {
      removed.push(id);
      return { outcome: "deleted" };
    },
  }));
}

const post = (text = "See 347 U.S. 483. A sentence that is never stored.") =>
  POST(
    new Request("http://localhost/api/checks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    }),
  );
const list = () => LIST(new Request("http://localhost/api/checks"));
const params = (runId: string) => ({ params: Promise.resolve({ runId }) }) as never;
const one = (runId: string) =>
  ONE(new Request(`http://localhost/api/checks/${runId}`), params(runId));
const stream = (runId: string) =>
  STREAM(new Request(`http://localhost/api/checks/${runId}/stream`), params(runId));
const stop = (runId: string) =>
  STOP(new Request(`http://localhost/api/checks/${runId}/stop`, { method: "POST" }), params(runId));
const remove = (runId: string) =>
  REMOVE(new Request(`http://localhost/api/checks/${runId}`, { method: "DELETE" }), params(runId));

async function startAs(who: MemberRow | null, runId: string): Promise<void> {
  member = who;
  start.mockResolvedValue({ runId });
  expect((await post()).status).toBe(200);
}

describe("a start that can't be recorded is undone", () => {
  afterEach(() => {
    addFails = false;
  });

  it("a member's run is cancelled when its row can't be added, and the answer is the route's error copy", async () => {
    world("running");
    addFails = true;
    member = sam;
    start.mockResolvedValue({ runId: "wrun_unrecorded" });
    const res = await post();
    expect(res.status).toBe(500);
    const body = await res.text();
    expect(body).not.toContain("Ridgeway");
    expect(cancelled).toEqual(["wrun_unrecorded"]);
  });
});

describe("a draft for a client who declined AI use", () => {
  const DRAFT = "Bellhaven Marine Supply Inc. moves to dismiss. See 347 U.S. 483.";
  const choose = (consent: boolean | null) => db.asServer((q) => q.query("update public.clients set ai_consent = $2 where id = $1", [SEED.clients.bellhaven, consent]));
  afterEach(() => choose(null));

  it("isn't checked, and says why; one for anybody else is", async () => {
    world();
    start.mockResolvedValue({ runId: "wrun_theirs" });
    member = dana;
    await choose(false);
    const res = await post(DRAFT);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "This names Bellhaven Marine Supply Inc., a client who declined AI use. Checking citations uses AI, so Spector didn't check it." });
    expect(start).not.toHaveBeenCalled();
    // A case with their name in it is a case.
    expect((await post("See Bellhaven Marine Supply, Inc. v. Ortiz, 512 F.3d 88 (2d Cir. 2008).")).status).toBe(200);
    for (const consent of [true, null]) {
      await choose(consent);
      expect((await post(DRAFT)).status).toBe(200);
    }
  });

  it("is checked for a visitor, who has no clients here", async () => {
    world();
    start.mockResolvedValue({ runId: "wrun_visitors_draft" });
    await choose(false);
    expect((await post(DRAFT)).status).toBe(200);
  });
});

describe("a member's checks live in the firm database", () => {
  it("a start is a firm row: cite_check, model 'auto', the member's firm, never the text; listed without ownerId", async () => {
    world();
    await startAs(sam, "wrun_sam_a");
    const raw = (
      await db.asServer((q) =>
        q.query<Record<string, unknown>>(
          "select task, spector_model, workspace_id::text as ws, created_by::text as by, summary from public.verification_runs where run_ref = 'wrun_sam_a'",
        ),
      )
    ).rows[0];
    expect(raw).toEqual({
      task: "cite_check",
      spector_model: "auto",
      ws: SEED.firmId,
      by: sam.userId,
      summary: null,
    });
    // Not in the local (visitor) store.
    expect(await checkStoreFromEnv(process.env)!.get("wrun_sam_a")).toBeNull();
    const body = await (await list()).json();
    const mine = body.checks.find((c: { id: string }) => c.id === "wrun_sam_a");
    expect(mine).toMatchObject({ id: "wrun_sam_a", state: "running", matter: null });
    expect(JSON.stringify(body)).not.toContain("ownerId");
    expect(JSON.stringify(body)).not.toContain("never stored");
  });

  it("an unfiled check of Sam's is absent from Dana's list and reads to her like an unknown id", async () => {
    world();
    await startAs(sam, "wrun_sam_unfiled");
    member = dana;
    const ids = (await (await list()).json()).checks.map((c: { id: string }) => c.id);
    expect(ids).not.toContain("wrun_sam_unfiled");
    const res = await one("wrun_sam_unfiled");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(UNKNOWN);
  });
});

describe("filing a check to a matter", () => {
  it("Sam files his check to Ridgeway: the answer names the matter, the record carries it, the matter lists it, one check_filed row", async () => {
    world();
    await startAs(sam, "wrun_sam_ridgeway");
    member = sam;
    expect((await filingTargets()).map((t) => t.id)).toContain(ridgeway);
    expect(await fileCheckAction("wrun_sam_ridgeway", ridgeway)).toEqual({
      ok: true,
      matter: { id: ridgeway, name: "Ridgeway acquisition review" },
    });
    const body = await (await one("wrun_sam_ridgeway")).json();
    expect(body.check.matter).toEqual({ id: ridgeway, name: "Ridgeway acquisition review" });
    expect(body.check.ownerId).toBeUndefined();
    expect((await matterChecks(db, sam, ridgeway)).map((r) => r.id)).toContain("wrun_sam_ridgeway");
    const filed = (await listActivity(db, sam, ridgeway)).filter(
      (a) => a.action === "check_filed" && a.detail.document_name === "Pasted text",
    );
    expect(filed).toHaveLength(1);
  });

  it("Priya can't see Ridgeway in her targets, and filing to it answers like a missing matter", async () => {
    world();
    await startAs(priya, "wrun_priya_own");
    member = priya;
    expect((await filingTargets()).map((t) => t.id)).not.toContain(ridgeway);
    expect(await fileCheckAction("wrun_priya_own", ridgeway)).toEqual({
      ok: false,
      error: FILE_NOT_FOUND_COPY,
    });
    expect(await fileCheckAction("wrun_priya_own", "0badc0de-0000-4000-8000-000000000000")).toEqual(
      { ok: false, error: FILE_NOT_FOUND_COPY },
    );
    expect(await matterChecks(db, priya, ridgeway)).toEqual([]);
  });

  it("a check someone else ran, filed where the member can read it, is not theirs to move", async () => {
    world();
    await startAs(sam, "wrun_sam_dispute");
    member = sam;
    expect((await fileCheckAction("wrun_sam_dispute", dispute)).ok).toBe(true);
    member = priya;
    expect((await one("wrun_sam_dispute")).status).toBe(200);
    expect(await fileCheckAction("wrun_sam_dispute", SEED.matters.leaseRenewal)).toEqual({
      ok: false,
      error: FILE_NOT_YOURS_COPY,
    });
  });

  it("is refused to a visitor (sent to sign in)", async () => {
    member = null;
    await expect(fileCheckAction("wrun_sam_ridgeway", ridgeway)).rejects.toThrow(
      "redirect:/sign-in",
    );
  });
});

describe("the wall on every check route", () => {
  beforeAll(async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SPECTOR_DATA_DIR", dataDir);
    const samStore = (await checkStoreFor(process.env, sam))!;
    await samStore.add({
      id: "wrun_walled",
      documentName: "Ridgeway memo.docx",
      pasted: false,
      mode: "quick",
      startedAt: new Date().toISOString(),
      ownerId: null,
    });
    vi.unstubAllEnvs();
    await import("@spector/db").then(({ fileCheck }) =>
      fileCheck(db, sam, "wrun_walled", ridgeway),
    );
  });

  it("Priya gets the unknown-id 404 on the single-check, stream, stop and delete routes; nothing is touched", async () => {
    world();
    member = priya;
    for (const call of [one, stream, stop, remove]) {
      for (const id of ["wrun_walled", "wrun_never_was"]) {
        const res = await call(id);
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual(UNKNOWN);
      }
    }
    expect(cancelled).toEqual([]);
    expect(removed).toEqual([]);
    expect(await checkAccessTo(process.env, "wrun_walled")).toBe("not_found");
    expect((await (await list()).json()).checks.map((c: { id: string }) => c.id)).not.toContain(
      "wrun_walled",
    );
    member = sam;
    expect((await (await checkStoreFor(process.env, sam))!.get("wrun_walled"))?.state).toBe(
      "running",
    );
  });

  it("Sam, who ran it, reads and streams it; Dana, on the team, reads it but can't stop or delete it", async () => {
    world();
    member = sam;
    expect(await checkAccessTo(process.env, "wrun_walled")).toBe("ok");
    expect((await one("wrun_walled")).status).toBe(200);
    // `mine` is computed on the server: Sam ran it, Dana didn't; never the owner's id.
    expect((await (await one("wrun_walled")).json()).check.mine).toBe(true);
    expect((await matterChecks(db, sam, ridgeway)).find((r) => r.id === "wrun_walled")?.mine).toBe(
      true,
    );
    member = dana;
    expect((await (await one("wrun_walled")).json()).check.mine).toBe(false);
    const listed = (await (await list()).json()).checks.find(
      (c: { id: string }) => c.id === "wrun_walled",
    );
    expect(listed).toMatchObject({ mine: false });
    expect(listed.ownerId).toBeUndefined();
    expect((await matterChecks(db, dana, ridgeway)).find((r) => r.id === "wrun_walled")?.mine).toBe(
      false,
    );
    member = sam;
    expect((await stream("wrun_walled")).status).toBe(200);
    member = dana;
    expect((await one("wrun_walled")).status).toBe(200);
    expect((await stop("wrun_walled")).status).toBe(404);
    expect((await remove("wrun_walled")).status).toBe(404);
    expect(cancelled).toEqual([]);
  });

  it("Sam stops, then deletes, his own check", async () => {
    world();
    member = sam;
    expect(await (await stop("wrun_walled")).json()).toEqual({ state: "stopped" });
    expect(cancelled).toEqual(["wrun_walled"]);
    expect((await (await one("wrun_walled")).json()).check.state).toBe("stopped");
    statuses.set("wrun_walled", "cancelled");
    expect((await remove("wrun_walled")).status).toBe(204);
    expect(removed).toEqual(["wrun_walled"]);
    expect((await one("wrun_walled")).status).toBe(404);
  });

  it("with the firm database off (production), checkAccessTo is ok: no filter, as before", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(await checkAccessTo(process.env, "wrun_anything")).toBe("ok");
    // The local store, exactly as today, for a member as for anyone.
    expect(await checkStoreFor(process.env, sam)).toBe(checkStoreFromEnv(process.env));
  });
});

describe("a visitor, with the firm database on, keeps the local store as before", () => {
  it("starts, lists, reads, stops and deletes their own check; it never reaches the firm database", async () => {
    world();
    await startAs(null, "wrun_visitor");
    expect(jar.has("spector_visitor")).toBe(true);
    expect((await checkStoreFromEnv(process.env)!.get("wrun_visitor"))?.ownerId).toMatch(
      /^visitor:/,
    );
    const inFirm = await db.asServer((q) =>
      q.query("select 1 from public.verification_runs where run_ref = 'wrun_visitor'"),
    );
    expect(inFirm.rows).toHaveLength(0);
    expect(
      (await (await list()).json()).checks.map((c: { id: string; mine: boolean }) => [
        c.id,
        c.mine,
      ]),
    ).toEqual([["wrun_visitor", true]]);
    expect((await (await one("wrun_visitor")).json()).check.mine).toBe(true);
    expect((await one("wrun_visitor")).status).toBe(200);
    expect((await stream("wrun_visitor")).status).toBe(200);
    expect(await (await stop("wrun_visitor")).json()).toEqual({ state: "stopped" });
    expect((await remove("wrun_visitor")).status).toBe(204);
    expect((await one("wrun_visitor")).status).toBe(404);
  });

  it("a visitor reads a member's check exactly like an unknown id", async () => {
    world();
    await startAs(sam, "wrun_sam_for_visitor");
    await startAs(null, "wrun_visitor_two");
    member = null;
    for (const call of [one, stream, stop, remove]) {
      const res = await call("wrun_sam_for_visitor");
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual(UNKNOWN);
    }
  });
});

describe("retention over the firm database", () => {
  it("the purge reads any member's expired checks as the server and deletes them", async () => {
    world("completed");
    const { purgeExpired, workflowCheckRuns } = await import("./check-retention");
    const { serverCheckStore } = await import("./check-store");
    vi.stubEnv("SPECTOR_DATA_DIR", dataDir);
    const old = new Date(Date.now() - 40 * 86_400_000).toISOString();
    const priyaStore = (await checkStoreFor(process.env, priya))!;
    await priyaStore.add({
      id: "wrun_expired",
      documentName: "old.pdf",
      pasted: false,
      mode: "quick",
      startedAt: old,
      ownerId: null,
    });
    await priyaStore.settle("wrun_expired", {
      state: "finished",
      finishedAt: old,
      counts: {
        Verified: 0,
        "Needs review": 0,
        "Not found": 0,
        Mismatch: 0,
        Unchecked: 0,
        "Not finished": 0,
      },
      summary: "",
    });
    const server = (await serverCheckStore(process.env))!;
    expect(await serverCheckStore(process.env)).toBe(server);
    expect(
      await purgeExpired({ store: server, runs: workflowCheckRuns, retentionDays: 30 }),
    ).toBeGreaterThanOrEqual(1);
    expect(removed).toContain("wrun_expired");
    expect(await priyaStore.get("wrun_expired")).toBeNull();
  });
});

describe("on a deployment with the hosted database (no local store)", () => {
  beforeEach(() => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("SPECTOR_DATABASE_URL", HOSTED);
  });

  it("a member's check is a row in the hosted firm database, listed and read back; History is on", async () => {
    world();
    const { navFeatures } = await import("./checks-server");
    expect(navFeatures(process.env).history).toBe(true);
    expect(checkStoreFromEnv(process.env)).toBeNull();
    await startAs(sam, "wrun_hosted_sam");
    const row = await db.asServer((q) =>
      q.query<{ by: string }>(
        "select created_by::text as by from public.verification_runs where run_ref = 'wrun_hosted_sam'",
      ),
    );
    expect(row.rows).toEqual([{ by: sam.userId }]);
    const body = await (await list()).json();
    expect(body.checks.map((c: { id: string }) => c.id)).toContain("wrun_hosted_sam");
    expect((await one("wrun_hosted_sam")).status).toBe(200);
  });

  it("a visitor is asked to sign in: 401, no run started, no cookie set, no day's slot spent", async () => {
    member = null;
    const before = await db.asServer((q) =>
      q.query<{ runs: number }>(
        "select coalesce(sum(runs), 0)::int as runs from public.daily_run_counts where scope = 'global'",
      ),
    );
    const res = await post();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Sign in to run a check." });
    expect(start).not.toHaveBeenCalled();
    expect(jar.size).toBe(0);
    const after = await db.asServer((q) =>
      q.query<{ runs: number }>(
        "select coalesce(sum(runs), 0)::int as runs from public.daily_run_counts where scope = 'global'",
      ),
    );
    expect(after.rows[0]!.runs).toBe(before.rows[0]!.runs);
  });

  it("a member's store is the firm database even with no local history, and the purge's server store is the hosted one", async () => {
    world();
    const { serverCheckStore } = await import("./check-store");
    await startAs(priya, "wrun_hosted_priya");
    const server = await serverCheckStore(process.env);
    expect(server).not.toBeNull();
    expect(await server!.get("wrun_hosted_priya")).toMatchObject({
      id: "wrun_hosted_priya",
      ownerId: priya.userId,
    });
  });

  it("with the hosted database unable to open, a member gets 503 with fixed copy and nothing starts", async () => {
    dbBroken = true;
    try {
      member = sam;
      const res = await post();
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: CHECKS_UNAVAILABLE_COPY });
      expect(start).not.toHaveBeenCalled();
    } finally {
      dbBroken = false;
    }
  });
});

describe("claims and local deletes never cross the firm database (fix round 1)", () => {
  const V = "visitor:33333333-3333-4333-8333-333333333333";
  const base = { pasted: false, mode: "quick" as const, startedAt: "2026-12-06T10:00:00.000Z" };

  it("each check moves on its own: one already in the firm is skipped and its local row removed, never given to another member", async () => {
    const local = checkStoreFromEnv(process.env)!;
    const danaStore = (await checkStoreFor(process.env, dana))!;
    const priyaStore = (await checkStoreFor(process.env, priya))!;
    // Dana's claim wrote wrun_twin to the firm but crashed before removing the local row.
    await danaStore.add({ ...base, id: "wrun_twin", documentName: "t.pdf", ownerId: null });
    await local.add({ ...base, id: "wrun_twin", documentName: "t.pdf", ownerId: V });
    await local.add({ ...base, id: "wrun_fresh", documentName: "f.pdf", ownerId: V });
    // Priya signs in on the same browser: she gets the fresh one only; the twin stays Dana's.
    expect(await moveVisitorChecks(local, priyaStore, V)).toEqual({ moved: 1, failed: 0 });
    expect(await priyaStore.get("wrun_fresh")).toMatchObject({ ownerId: priya.userId });
    expect(await priyaStore.get("wrun_twin")).toBeNull();
    expect((await danaStore.get("wrun_twin"))?.ownerId).toBe(dana.userId);
    expect(await local.get("wrun_twin")).toBeNull();
    expect(await local.get("wrun_fresh")).toBeNull();
  });

  it("a failure on one check doesn't stop the others, and the failed one stays for the next sign-in", async () => {
    const local = checkStoreFromEnv(process.env)!;
    const samStore = (await checkStoreFor(process.env, sam))!;
    await local.add({ ...base, id: "wrun_bad", documentName: "b.pdf", ownerId: V });
    await local.add({ ...base, id: "wrun_good", documentName: "g.pdf", ownerId: V });
    const flaky = {
      ...samStore,
      add: async (c: Parameters<typeof samStore.add>[0]) =>
        c.id === "wrun_bad" ? Promise.reject(new Error("down")) : samStore.add(c),
    };
    expect(await moveVisitorChecks(local, flaky, V)).toEqual({ moved: 1, failed: 1 });
    expect(await samStore.get("wrun_good")).not.toBeNull();
    expect((await local.get("wrun_bad"))?.ownerId).toBe(V);
    expect(await moveVisitorChecks(local, samStore, V)).toEqual({ moved: 1, failed: 0 });
  });

  it("a visitor deleting a local twin of a firm check removes only the local row, never the run's data", async () => {
    world("completed");
    const local = checkStoreFromEnv(process.env)!;
    const samStore = (await checkStoreFor(process.env, sam))!;
    await samStore.add({ ...base, id: "wrun_shared", documentName: "s.pdf", ownerId: null });
    member = null;
    await startAs(null, "wrun_visitor_three");
    const visitor = (await local.get("wrun_visitor_three"))!.ownerId!;
    await local.add({ ...base, id: "wrun_shared", documentName: "s.pdf", ownerId: visitor });
    await local.settle("wrun_shared", {
      state: "finished",
      finishedAt: base.startedAt,
      counts: {
        Verified: 0,
        "Needs review": 0,
        "Not found": 0,
        Mismatch: 0,
        Unchecked: 0,
        "Not finished": 0,
      },
      summary: "",
    });
    expect((await remove("wrun_shared")).status).toBe(204);
    expect(removed).not.toContain("wrun_shared");
    expect(await local.get("wrun_shared")).toBeNull();
    expect(await samStore.get("wrun_shared")).not.toBeNull();
  });

  it("the local purge never removes run data for a run that has a firm row", async () => {
    world("completed");
    const { purgeExpiredFromEnv } = await import("./check-retention");
    const local = checkStoreFromEnv(process.env)!;
    const samStore = (await checkStoreFor(process.env, sam))!;
    const old = new Date(Date.now() - 40 * 86_400_000).toISOString();
    await samStore.add({
      ...base,
      id: "wrun_old_twin",
      documentName: "o.pdf",
      startedAt: new Date().toISOString(),
      ownerId: null,
    });
    await local.add({
      ...base,
      id: "wrun_old_twin",
      documentName: "o.pdf",
      startedAt: old,
      ownerId: V,
    });
    await local.settle("wrun_old_twin", {
      state: "finished",
      finishedAt: old,
      counts: {
        Verified: 0,
        "Needs review": 0,
        "Not found": 0,
        Mismatch: 0,
        Unchecked: 0,
        "Not finished": 0,
      },
      summary: "",
    });
    await purgeExpiredFromEnv(process.env);
    expect(removed).not.toContain("wrun_old_twin");
    expect(await local.get("wrun_old_twin")).toBeNull();
    expect(await samStore.get("wrun_old_twin")).not.toBeNull();
  });
});

describe("fix round 2", () => {
  const V = "visitor:44444444-4444-4444-8444-444444444444";
  const base = { pasted: false, mode: "quick" as const, startedAt: "2026-12-06T10:00:00.000Z" };
  const zero = {
    Verified: 0,
    "Needs review": 0,
    "Not found": 0,
    Mismatch: 0,
    Unchecked: 0,
    "Not finished": 0,
  };
  afterEach(() => {
    dbBroken = false;
  });

  it("with the firm database unable to open, a signed-in member gets 503 with fixed copy from every check route", async () => {
    world("running");
    await startAs(sam, "wrun_m_broken");
    dbBroken = true;
    const answers = [
      await post(),
      await list(),
      await one("wrun_m_broken"),
      await stream("wrun_m_broken"),
      await stop("wrun_m_broken"),
      await remove("wrun_m_broken"),
    ];
    for (const res of answers) {
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: CHECKS_UNAVAILABLE_COPY });
    }
    expect(cancelled).toEqual([]);
    expect(removed).toEqual([]);
  });

  it("with the firm database unable to open, a visitor's delete answers 503 and removes nothing", async () => {
    world("completed");
    await startAs(null, "wrun_v_broken");
    const local = checkStoreFromEnv(process.env)!;
    await local.settle("wrun_v_broken", {
      state: "finished",
      finishedAt: base.startedAt,
      counts: zero,
      summary: "",
    });
    dbBroken = true;
    expect((await remove("wrun_v_broken")).status).toBe(503);
    expect(removed).toEqual([]);
    expect(await local.get("wrun_v_broken")).not.toBeNull();
  });

  it("with the firm database unable to open, the local purge skips the row and removes no data", async () => {
    world("completed");
    const { purgeExpired, workflowCheckRuns } = await import("./check-retention");
    const { firmOwnsRun } = await import("./check-store");
    const local = checkStoreFromEnv(process.env)!;
    const old = new Date(Date.now() - 40 * 86_400_000).toISOString();
    await local.add({
      ...base,
      id: "wrun_v_old_broken",
      documentName: "o.pdf",
      startedAt: old,
      ownerId: V,
    });
    await local.settle("wrun_v_old_broken", {
      state: "finished",
      finishedAt: old,
      counts: zero,
      summary: "",
    });
    dbBroken = true;
    const ownedElsewhere = await firmOwnsRun(process.env);
    expect(ownedElsewhere).toBeDefined();
    const now = new Date(Date.now() + 2 * 3_600_000); // past the hourly throttle
    expect(
      await purgeExpired(
        {
          store: local,
          runs: workflowCheckRuns,
          retentionDays: 30,
          ownedElsewhere: ownedElsewhere!,
        },
        now,
      ),
    ).toBe(0);
    expect(removed).not.toContain("wrun_v_old_broken");
    expect(await local.get("wrun_v_old_broken")).not.toBeNull();
  });

  it("a teammate reading an ended filed check sees it ended, and the row is settled; Priya still sees nothing", async () => {
    world("running");
    await startAs(sam, "wrun_team_settle");
    await import("@spector/db").then(({ fileCheck }) =>
      fileCheck(db, sam, "wrun_team_settle", ridgeway),
    );
    statuses.set("wrun_team_settle", "completed");
    member = dana;
    // The stand-in world's run ended without a run_completed event, so it settles as not finished: what
    // matters is that it no longer reads "Checking" for Dana, and the row itself is settled.
    expect((await (await one("wrun_team_settle")).json()).check.state).toBe("not_finished");
    const row = await db.asServer((q) =>
      q.query<{ status: string }>(
        "select status::text as status from public.verification_runs where run_ref = 'wrun_team_settle'",
      ),
    );
    expect(row.rows[0]?.status).toBe("failed");
    member = sam;
    expect((await (await one("wrun_team_settle")).json()).check.state).toBe("not_finished");
    member = priya;
    const res = await one("wrun_team_settle");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(UNKNOWN);
  });

  it("the pg store's settle by a member who can't read the check changes nothing, like a missing id", async () => {
    const samStore = (await checkStoreFor(process.env, sam))!;
    await samStore.add({ ...base, id: "wrun_walled_settle", documentName: "w.pdf", ownerId: null });
    await import("@spector/db").then(({ fileCheck }) =>
      fileCheck(db, sam, "wrun_walled_settle", ridgeway),
    );
    const priyaStore = (await checkStoreFor(process.env, priya))!;
    const s = { state: "finished" as const, finishedAt: base.startedAt, counts: zero, summary: "" };
    expect(await priyaStore.settle("wrun_walled_settle", s)).toBe(false);
    expect(await priyaStore.settle("wrun_never_was", s)).toBe(false);
    expect((await samStore.get("wrun_walled_settle"))?.state).toBe("running");
  });

  it("a claim retry saves the result when the firm copy is still running", async () => {
    const V = "visitor:55555555-5555-4555-8555-555555555555";
    const local = checkStoreFromEnv(process.env)!;
    const samStore = (await checkStoreFor(process.env, sam))!;
    // An earlier claim added the check but failed to save its result.
    await samStore.add({ ...base, id: "wrun_half_claimed", documentName: "h.pdf", ownerId: null });
    await local.add({ ...base, id: "wrun_half_claimed", documentName: "h.pdf", ownerId: V });
    await local.settle("wrun_half_claimed", {
      state: "finished",
      finishedAt: "2026-12-06T10:05:00.000Z",
      counts: { ...zero, Verified: 2 },
      summary: "2 citations: 2 verified",
    });
    expect(await moveVisitorChecks(local, samStore, V)).toEqual({ moved: 0, failed: 0 });
    expect(await samStore.get("wrun_half_claimed")).toMatchObject({
      state: "finished",
      summary: "2 citations: 2 verified",
    });
    expect(await local.get("wrun_half_claimed")).toBeNull();
  });
});
