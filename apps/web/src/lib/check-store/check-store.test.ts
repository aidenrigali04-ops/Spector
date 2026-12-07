import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { StatusCounts } from "@spector/core";
import { openLocalDb, SEED, seedLocalFirm, type LocalDb } from "@spector/db";
import { countsLine, parseCheckRecord, publicRecord } from "@/lib/check-record";
import { localWorldEnv } from "@/lib/local-world";
import { checkStoreFromEnv, type CheckStore, type NewCheck, type Settlement } from "./index";
import { memoryCheckStore } from "./memory";
import { pgCheckStore } from "./pg";
import { sqliteCheckStore } from "./sqlite";

const tmp = mkdtempSync(join(tmpdir(), "spector-check-store-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const freshFile = () => join(tmp, `run-${(n += 1)}`, "checks.db");

const counts = (over: Partial<StatusCounts> = {}): StatusCounts => ({
  Verified: 0,
  "Needs review": 0,
  "Not found": 0,
  Mismatch: 0,
  Unchecked: 0,
  "Not finished": 0,
  ...over,
});

const check = (id: string, startedAt: string, ownerId: string | null = null): NewCheck => ({
  id,
  documentName: `${id}.pdf`,
  pasted: false,
  mode: "quick",
  startedAt,
  ownerId,
});

const settlement: Settlement = {
  state: "finished",
  finishedAt: "2026-12-06T10:05:00.000Z",
  counts: counts({ Verified: 2 }),
  summary: "2 citations: 2 verified · checked Dec 6, 2026",
};

// The firm database (F6) on a fresh local folder: the real migrations and seed. Each pg store starts empty
// and is Dana's; the walls themselves are tested in packages/db/test/checks-repo.test.ts and the routes.
let pgDb: LocalDb;
beforeAll(async () => {
  pgDb = await openLocalDb(join(tmp, "pg", "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(pgDb);
}, 120_000);
afterAll(async () => {
  await pgDb?.close();
});
const DANA = { userId: SEED.people.dana, firmId: SEED.firmId };
async function freshPg(): Promise<CheckStore> {
  await pgDb.asServer((q) => q.query("delete from public.verification_runs"));
  return pgCheckStore(pgDb, DANA);
}

type Make = () => CheckStore | Promise<CheckStore>;
const localImpls: Array<[string, Make]> = [
  ["memory", () => memoryCheckStore()],
  ["sqlite", () => sqliteCheckStore(freshFile())],
];
// Every store, the firm database's included: the owner-free contract (N2, N6b).
const impls: Array<[string, Make]> = [...localImpls, ["pg", freshPg]];
const ownerOf: Record<string, string | null> = { memory: null, sqlite: null, pg: SEED.people.dana };

describe.each(impls)("%s check store", (name, make) => {
  it("adds then gets a running record", async () => {
    const store = await make();
    await store.add(check("wrun_a", "2026-12-06T10:00:00.000Z"));
    const { ownerId, matter, ...rest } = (await store.get("wrun_a"))!;
    expect(rest).toEqual({
      id: "wrun_a",
      documentName: "wrun_a.pdf",
      pasted: false,
      mode: "quick",
      state: "running",
      startedAt: "2026-12-06T10:00:00.000Z",
      finishedAt: null,
      counts: null,
      summary: null,
    });
    // The firm database's owner is whoever ran it; a local store keeps the NewCheck's (null here).
    expect(ownerId).toBe(ownerOf[name]);
    expect(matter ?? null).toBeNull();
  });

  it("answers null for an unknown id", async () => {
    expect(await (await make()).get("wrun_nope")).toBeNull();
  });

  it("lists newest first and honours limit", async () => {
    const store = await make();
    await store.add(check("wrun_1", "2026-12-06T10:00:00.000Z"));
    await store.add(check("wrun_3", "2026-12-06T12:00:00.000Z"));
    await store.add(check("wrun_2", "2026-12-06T11:00:00.000Z"));
    expect((await store.list()).map((c) => c.id)).toEqual(["wrun_3", "wrun_2", "wrun_1"]);
    expect((await store.list({ limit: 2 })).map((c) => c.id)).toEqual(["wrun_3", "wrun_2"]);
  });

  it("settles once and ignores a second settle", async () => {
    const store = await make();
    await store.add(check("wrun_s", "2026-12-06T10:00:00.000Z"));
    expect(await store.settle("wrun_s", settlement)).toBe(true);
    expect(await store.settle("wrun_s", { ...settlement, state: "stopped", summary: "other" })).toBe(false);
    expect(await store.settle("wrun_unknown", settlement)).toBe(false);
    expect(await store.get("wrun_s")).toMatchObject({
      state: "finished",
      finishedAt: settlement.finishedAt,
      counts: settlement.counts,
      summary: settlement.summary,
    });
  });

  it("settles a stopped check as stopped", async () => {
    const store = await make();
    await store.add(check("wrun_st", "2026-12-06T10:00:00.000Z"));
    expect(await store.settle("wrun_st", { ...settlement, state: "stopped" })).toBe(true);
    expect(await store.get("wrun_st")).toMatchObject({ state: "stopped", finishedAt: settlement.finishedAt });
  });
});

describe("pg check store as the server", () => {
  it("never adds a check, and moves no visitor's checks (they never live in the firm database)", async () => {
    await freshPg();
    const server = pgCheckStore(pgDb, "server");
    await expect(server.add(check("wrun_srv", "2026-12-06T10:00:00.000Z"))).rejects.toThrow();
    expect(await pgCheckStore(pgDb, DANA).reown("visitor:11111111-1111-4111-8111-111111111111", SEED.people.dana)).toBe(0);
    await expect(pgCheckStore(pgDb, DANA).reown("u-sam", SEED.people.dana)).rejects.toThrow();
  });
});

describe.each(localImpls)("%s check store, owners", (_name, make) => {

  it("shows a member only their own checks, and ownerless ones only to the firm's owner (RF1)", async () => {
    const store = await make();
    await store.add(check("wrun_dana", "2026-12-06T10:00:00.000Z", "dana"));
    await store.add(check("wrun_priya", "2026-12-06T11:00:00.000Z", "priya"));
    await store.add(check("wrun_old", "2026-12-06T09:00:00.000Z", null));
    const priya = { memberId: "priya", seesOwnerless: false };
    const dana = { memberId: "dana", seesOwnerless: true };
    expect((await store.list({ viewer: priya })).map((r) => r.id)).toEqual(["wrun_priya"]);
    expect((await store.list({ viewer: dana })).map((r) => r.id)).toEqual(["wrun_dana", "wrun_old"]);
    expect(await store.get("wrun_dana", priya)).toBeNull();
    expect(await store.get("wrun_old", priya)).toBeNull();
    expect((await store.get("wrun_old", dana))?.id).toBe("wrun_old");
    expect((await store.get("wrun_dana", dana))?.ownerId).toBe("dana");
    // No viewer (the firm database is off): everything, as before.
    expect((await store.list()).map((r) => r.id)).toEqual(["wrun_priya", "wrun_dana", "wrun_old"]);
  });

  it("keeps a visitor's checks apart: a visitor sees only their own, never a member's or an ownerless one", async () => {
    const store = await make();
    const v1 = "visitor:11111111-1111-4111-8111-111111111111";
    const v2 = "visitor:22222222-2222-4222-8222-222222222222";
    await store.add(check("wrun_v1", "2026-12-06T10:00:00.000Z", v1));
    await store.add(check("wrun_v2", "2026-12-06T11:00:00.000Z", v2));
    await store.add(check("wrun_dana", "2026-12-06T12:00:00.000Z", "dana"));
    await store.add(check("wrun_old", "2026-12-06T09:00:00.000Z", null));
    const visitor1 = { memberId: v1, seesOwnerless: false };
    const dana = { memberId: "dana", seesOwnerless: true };
    expect((await store.list({ viewer: visitor1 })).map((r) => r.id)).toEqual(["wrun_v1"]);
    expect(await store.get("wrun_v2", visitor1)).toBeNull();
    expect(await store.get("wrun_dana", visitor1)).toBeNull();
    expect(await store.get("wrun_old", visitor1)).toBeNull();
    // A member, even the firm's owner, never sees a visitor's check.
    expect((await store.list({ viewer: dana })).map((r) => r.id)).toEqual(["wrun_dana", "wrun_old"]);
    expect(await store.get("wrun_v1", dana)).toBeNull();
  });

  it("re-owns one visitor's checks to a member, and nothing else", async () => {
    const store = await make();
    const v1 = "visitor:11111111-1111-4111-8111-111111111111";
    const v2 = "visitor:22222222-2222-4222-8222-222222222222";
    await store.add(check("wrun_v1a", "2026-12-06T10:00:00.000Z", v1));
    await store.add(check("wrun_v1b", "2026-12-06T10:30:00.000Z", v1));
    await store.add(check("wrun_v2", "2026-12-06T11:00:00.000Z", v2));
    await store.add(check("wrun_sam", "2026-12-06T12:00:00.000Z", "sam"));
    await store.add(check("wrun_old", "2026-12-06T09:00:00.000Z", null));
    expect(await store.reown(v1, "priya")).toBe(2);
    const priya = { memberId: "priya", seesOwnerless: false };
    expect((await store.list({ viewer: priya })).map((r) => r.id)).toEqual(["wrun_v1b", "wrun_v1a"]);
    expect((await store.list({ viewer: { memberId: v1, seesOwnerless: false } })).map((r) => r.id)).toEqual([]);
    expect((await store.get("wrun_v2"))?.ownerId).toBe(v2);
    expect((await store.get("wrun_sam"))?.ownerId).toBe("sam");
    expect((await store.get("wrun_old"))?.ownerId).toBeNull();
    // Only a visitor's checks can be claimed: never a member's, never the ownerless ones.
    await expect(store.reown("sam", "priya")).rejects.toThrow();
    await expect(store.reown("", "priya")).rejects.toThrow();
    await expect(store.reown("visitor:not-a-uuid", "priya")).rejects.toThrow();
    expect((await store.get("wrun_sam"))?.ownerId).toBe("sam");
    expect((await store.get("wrun_old"))?.ownerId).toBeNull();
  });
});

describe.each(impls)("%s check store, delete and retention reads", (_name, make) => {
  const done = (over: Partial<Settlement> = {}): Settlement => ({ ...settlement, ...over });

  it("deletes a check and says whether it was there", async () => {
    const store = await make();
    await store.add(check("wrun_d", "2026-12-06T10:00:00.000Z"));
    expect(await store.delete("wrun_d")).toBe(true);
    expect(await store.get("wrun_d")).toBeNull();
    expect(await store.list()).toEqual([]);
    expect(await store.delete("wrun_d")).toBe(false);
    expect(await store.delete("wrun_never")).toBe(false);
  });

  it("lists finished, stopped and gone checks older than a time, never a running one, whoever owns them", async () => {
    const store = await make();
    await store.add(check("wrun_old_fin", "2026-10-01T10:00:00.000Z", "u-dana"));
    await store.settle("wrun_old_fin", done({ finishedAt: "2026-10-01T10:05:00.000Z" }));
    await store.add(check("wrun_old_stop", "2026-10-02T10:00:00.000Z", "visitor:abc"));
    await store.settle("wrun_old_stop", done({ state: "stopped", finishedAt: "2026-10-02T10:05:00.000Z" }));
    await store.add(check("wrun_old_gone", "2026-10-03T10:00:00.000Z"));
    await store.settle("wrun_old_gone", { state: "not_finished", finishedAt: null, counts: counts(), summary: "", gone: true });
    await store.add(check("wrun_old_running", "2026-09-01T10:00:00.000Z"));
    await store.add(check("wrun_new_fin", "2026-12-05T10:00:00.000Z"));
    await store.settle("wrun_new_fin", done({ finishedAt: "2026-12-05T10:05:00.000Z" }));

    const ids = await store.listFinishedBefore("2026-11-01T00:00:00.000Z");
    expect([...ids].sort()).toEqual(["wrun_old_fin", "wrun_old_gone", "wrun_old_stop"]);
    expect(await store.listFinishedBefore("2026-09-01T00:00:00.000Z")).toEqual([]);
  });

  it("lists running checks started before a time, whoever owns them, and no settled one", async () => {
    const store = await make();
    await store.add(check("wrun_stale", "2026-10-01T10:00:00.000Z", "visitor:abc"));
    await store.add(check("wrun_stale_fin", "2026-10-01T11:00:00.000Z"));
    await store.settle("wrun_stale_fin", done({ finishedAt: "2026-10-01T11:05:00.000Z" }));
    await store.add(check("wrun_fresh", "2026-12-05T10:00:00.000Z"));
    expect(await store.listRunningBefore("2026-11-01T00:00:00.000Z")).toEqual(["wrun_stale"]);
    expect(await store.listRunningBefore("2026-09-01T00:00:00.000Z")).toEqual([]);
  });
});

describe.each(impls)("%s check store, a run that went missing", (_name, make) => {
  const gone: Settlement = { state: "not_finished", finishedAt: null, counts: counts(), summary: "", gone: true };

  it("records a gone settlement with no finish time", async () => {
    const store = await make();
    await store.add(check("wrun_g", "2026-12-06T10:00:00.000Z"));
    await store.settle("wrun_g", gone);
    expect(await store.get("wrun_g")).toMatchObject({ state: "not_finished", finishedAt: null, summary: "" });
  });

  it("lets a real result replace a gone settlement once", async () => {
    const store = await make();
    await store.add(check("wrun_g", "2026-12-06T10:00:00.000Z"));
    expect(await store.settle("wrun_g", gone)).toBe(true);
    expect(await store.settle("wrun_g", settlement)).toBe(true);
    expect(await store.settle("wrun_g", { ...settlement, state: "stopped", summary: "other" })).toBe(false);
    expect(await store.get("wrun_g")).toMatchObject({ state: "finished", finishedAt: settlement.finishedAt, summary: settlement.summary });
  });

  it("never lets a gone settlement replace a real result", async () => {
    const store = await make();
    await store.add(check("wrun_g", "2026-12-06T10:00:00.000Z"));
    expect(await store.settle("wrun_g", settlement)).toBe(true);
    expect(await store.settle("wrun_g", gone)).toBe(false);
    expect(await store.get("wrun_g")).toMatchObject({ state: "finished", finishedAt: settlement.finishedAt });
  });
});

describe("sqlite check store on disk", () => {
  it("keeps a real result written by another process from being overwritten as gone", async () => {
    const file = freshFile();
    const a = sqliteCheckStore(file);
    const b = sqliteCheckStore(file);
    await a.add(check("wrun_x", "2026-12-06T10:00:00.000Z"));
    expect(await b.settle("wrun_x", settlement)).toBe(true);
    const gone: Settlement = { state: "not_finished", finishedAt: null, counts: counts(), summary: "", gone: true };
    expect(await a.settle("wrun_x", gone)).toBe(false);
    expect(await a.get("wrun_x")).toMatchObject({ state: "finished", finishedAt: settlement.finishedAt });
  });

  it("keeps its rows for a new store on the same file (a restart)", async () => {
    const file = freshFile();
    const first = sqliteCheckStore(file);
    await first.add(check("wrun_r", "2026-12-06T10:00:00.000Z"));
    await first.settle("wrun_r", settlement);
    const again = sqliteCheckStore(file);
    expect(await again.get("wrun_r")).toMatchObject({ id: "wrun_r", state: "finished", counts: settlement.counts });
  });

  // A2 fix round 1: a tenth column, owner_id (was "exactly the nine index columns").
  it("has exactly the ten index columns and none for a brief's text", async () => {
    const file = freshFile();
    await sqliteCheckStore(file).add(check("wrun_c", "2026-12-06T10:00:00.000Z"));
    const db = new DatabaseSync(file);
    const columns = (db.prepare("pragma table_info(checks)").all() as Array<{ name: string }>).map((c) => c.name);
    db.close();
    expect(columns).toEqual([
      "id",
      "document_name",
      "pasted",
      "mode",
      "state",
      "started_at",
      "finished_at",
      "counts_json",
      "summary",
      "owner_id",
    ]);
  });

  it("adds owner_id to a file made before it existed, keeping its rows as ownerless", async () => {
    const file = freshFile();
    const { mkdirSync } = await import("node:fs");
    const { dirname } = await import("node:path");
    mkdirSync(dirname(file), { recursive: true });
    const old = new DatabaseSync(file);
    old.exec(`create table checks (id text primary key, document_name text not null, pasted integer not null, mode text not null,
      state text not null, started_at text not null, finished_at text, counts_json text, summary text)`);
    old.exec("insert into checks values ('wrun_old', 'a.pdf', 0, 'quick', 'running', '2026-12-06T09:00:00.000Z', null, null, null)");
    old.close();
    const store = sqliteCheckStore(file);
    expect((await store.get("wrun_old"))?.ownerId).toBeNull();
    expect(await store.get("wrun_old", { memberId: "priya", seesOwnerless: false })).toBeNull();
  });
});

describe("checkStoreFromEnv", () => {
  it("is null in a production deployment and on Vercel", () => {
    expect(checkStoreFromEnv({ NODE_ENV: "production", SPECTOR_ENV: "production" }, tmp)).toBeNull();
    expect(checkStoreFromEnv({ VERCEL: "1" }, tmp)).toBeNull();
  });

  it("is one cached sqlite store under SPECTOR_DATA_DIR", async () => {
    const env = { SPECTOR_DATA_DIR: join(tmp, "data-dir") };
    const store = checkStoreFromEnv(env, tmp);
    expect(store).not.toBeNull();
    expect(checkStoreFromEnv(env, tmp)).toBe(store);
    await store!.add(check("wrun_e", "2026-12-06T10:00:00.000Z"));
    expect(await sqliteCheckStore(join(tmp, "data-dir", "checks.db")).get("wrun_e")).not.toBeNull();
  });
});

describe("localWorldEnv", () => {
  it("points the local world at .spector-data/workflow when nothing is set", () => {
    expect(localWorldEnv({}, "/app")).toEqual({
      WORKFLOW_TARGET_WORLD: "local",
      WORKFLOW_LOCAL_DATA_DIR: join("/app", ".spector-data", "workflow"),
    });
  });

  it("leaves a deployment or a chosen world alone", () => {
    expect(localWorldEnv({ VERCEL_DEPLOYMENT_ID: "dpl_1" }, "/app")).toEqual({});
    expect(localWorldEnv({ VERCEL: "1" }, "/app")).toEqual({});
    expect(localWorldEnv({ WORKFLOW_TARGET_WORLD: "postgres" }, "/app")).toEqual({});
  });
});

describe("countsLine", () => {
  it("lists the counts worst first and leaves zero parts out", () => {
    expect(countsLine(counts({ "Not found": 2, Mismatch: 1, Verified: 11 }), "finished")).toBe(
      "14 citations: 2 not found, 1 mismatch, 11 verified",
    );
    expect(
      countsLine(counts({ Verified: 1, "Needs review": 2, Unchecked: 1, "Not finished": 3, Mismatch: 2, "Not found": 1 }), "stopped"),
    ).toBe("10 citations: 1 not found, 2 mismatches, 2 need review, 1 unchecked, 3 not finished, 1 verified");
    expect(countsLine(counts({ "Needs review": 1 }), "not_finished")).toBe("1 citation: 1 needs review");
  });

  it("says there were no case citations only for a finished check", () => {
    expect(countsLine(counts(), "finished")).toBe("No case citations found");
    expect(countsLine(counts(), "stopped")).toBe("");
    expect(countsLine(counts(), "not_finished")).toBe("");
    expect(countsLine(counts(), "running")).toBe("");
  });
});

describe("parseCheckRecord", () => {
  it("accepts a record and refuses anything else", () => {
    const record = {
      id: "wrun_p",
      documentName: "Pasted text",
      pasted: true,
      mode: "thorough",
      state: "stopped",
      startedAt: "2026-12-06T10:00:00.000Z",
      finishedAt: "2026-12-06T10:01:00.000Z",
      counts: counts({ Verified: 1, "Not finished": 1 }),
      summary: "2 citations: 1 not finished, 1 verified",
    };
    expect(parseCheckRecord(record)).toEqual(record);
    expect(parseCheckRecord({ ...record, state: "done" })).toBeNull();
    // F6: the matter a check is filed to, or null when unfiled.
    const filed = { ...record, matter: { id: "m-1", name: "Bellhaven contract dispute" } };
    expect(parseCheckRecord(filed)).toEqual(filed);
    expect(parseCheckRecord({ ...record, matter: null })).toEqual({ ...record, matter: null });
    expect(parseCheckRecord({ ...record, matter: { id: "m-1" } })).toBeNull();
    // Fix round 1: whether the viewer ran it, computed on the server; optional so older shapes still parse.
    expect(parseCheckRecord({ ...record, mine: false })).toEqual({ ...record, mine: false });
    expect(parseCheckRecord({ ...record, mine: "yes" })).toBeNull();
  });

  it("publicRecord strips ownerId and says whether the viewer ran it", () => {
    const r = { ...check("wrun_m", "2026-12-06T10:00:00.000Z"), state: "running" as const, finishedAt: null, counts: null, summary: null };
    expect(publicRecord({ ...r, ownerId: "u-sam" }, { memberId: "u-sam", seesOwnerless: false })).toEqual({ ...r, mine: true, ownerId: undefined });
    expect(publicRecord({ ...r, ownerId: "u-sam" }, { memberId: "u-dana", seesOwnerless: true }).mine).toBe(false);
    expect(publicRecord({ ...r, ownerId: null }, { memberId: "u-dana", seesOwnerless: true }).mine).toBe(true);
    expect("ownerId" in publicRecord({ ...r, ownerId: "u-sam" }, undefined)).toBe(false);
    // The firm database off: no viewer, everyone may change everything, as before.
    expect(publicRecord({ ...r, ownerId: null }, undefined).mine).toBe(true);
    expect(parseCheckRecord(null)).toBeNull();
  });
});
