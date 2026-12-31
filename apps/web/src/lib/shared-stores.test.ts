import { afterEach, describe, expect, it, vi } from "vitest";
import { meteredCall, PROVIDER_MODELS, processSpendStore, SpendCapReached, SpendLedger, chooseProcessSpendStore } from "@spector/brain";
import { PostgresCaseIndex, PostgresDailyRunCounter, PostgresSpendLedger, type Queryable } from "@spector/db";
import { LayeredCache, MemoryCache } from "@spector/sources";
import { localDbFromEnv } from "./local-db";
import {
  appCaseIndex,
  appCaseText,
  appRunCounter,
  runCounterFor,
  sourceCacheFor,
  sourceCacheQueryable,
  spendStoreFor,
  chooseAppSpendStore,
} from "./shared-stores";

const broken: Queryable = {
  query: async () => {
    throw new Error("connection refused");
  },
};
const FILE = { SPECTOR_SPEND_FILE: "/tmp/spector-shared-stores-test/spend.json", SPECTOR_SPEND_CAP_USD: "5" };
const estimate = { inputTokens: 100, outputTokens: 100, cacheWrite: false, fallbackAttempts: 0 };
const usage = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };
const OFF = { VERCEL: "1" }; // the firm database is off on Vercel

afterEach(() => chooseProcessSpendStore(null));

describe("spendStoreFor", () => {
  it("is the file ledger by default and with SPECTOR_SPEND_STORE=file, even when a database is given", () => {
    expect(spendStoreFor(broken, FILE)).toBeInstanceOf(SpendLedger);
    expect(spendStoreFor(null, { ...FILE, SPECTOR_SPEND_STORE: "file" })).toBeInstanceOf(SpendLedger);
  });

  it("is the database ledger only with SPECTOR_SPEND_STORE=database and a database", () => {
    expect(spendStoreFor(broken, { ...FILE, SPECTOR_SPEND_STORE: "database" })).toBeInstanceOf(PostgresSpendLedger);
  });

  it("the database ledger refuses with the choke point's own SpendCapReached, so a run stops as it always has", async () => {
    const store = spendStoreFor(broken, { ...FILE, SPECTOR_SPEND_STORE: "database" });
    const send = vi.fn(async () => "ok");
    const err = await meteredCall(store, { model: PROVIDER_MODELS.opus, estimate }, send, () => [usage]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SpendCapReached);
    expect((err as SpendCapReached).reason).toBe("ledger_unavailable");
    expect(send).not.toHaveBeenCalled();
  });

  it("database without a database, or an unknown value, refuses every call (never falls back to another total)", async () => {
    for (const env of [{ ...FILE, SPECTOR_SPEND_STORE: "database" }, { ...FILE, SPECTOR_SPEND_STORE: "postgres" }]) {
      const store = spendStoreFor(null, env);
      const err = await store.reserve("top", 0.01).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(SpendCapReached);
      expect((err as SpendCapReached).reason).toBe("ledger_unavailable");
      expect((await store.status()).damaged).toMatch(/unavailable/);
    }
  });
});

describe("chooseAppSpendStore", () => {
  it("leaves the process on the file ledger by default", async () => {
    chooseAppSpendStore({ ...FILE, ...OFF });
    expect(await processSpendStore()).toBeInstanceOf(SpendLedger);
  });

  it("with the database chosen and no firm database (Vercel, production), every call is refused", async () => {
    chooseAppSpendStore({ ...FILE, ...OFF, SPECTOR_SPEND_STORE: "database" });
    const send = vi.fn(async () => "ok");
    await expect(meteredCall(undefined, { model: PROVIDER_MODELS.opus, estimate }, send, () => [usage])).rejects.toBeInstanceOf(SpendCapReached);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("runCounterFor and sourceCacheFor", () => {
  it("pick the database store when given one, else this machine's", async () => {
    expect(runCounterFor(broken, 3)).toBeInstanceOf(PostgresDailyRunCounter);
    const memory = runCounterFor(null, 1);
    expect(await memory.tryStart(new Date("2026-12-06T10:00:00Z"))).toBe(true);
    expect(await memory.tryStart(new Date("2026-12-06T11:00:00Z"))).toBe(false);
    const local = new MemoryCache();
    expect(sourceCacheFor(broken, () => new MemoryCache(), () => local)).toBeInstanceOf(LayeredCache);
    expect(sourceCacheFor(null, () => new MemoryCache(), () => local)).toBe(local);
  });

  it("a database counter that cannot be reached refuses the run", async () => {
    await expect(runCounterFor(broken, 3).tryStart()).rejects.toThrow(/connection refused/);
  });

  it("a database source cache that cannot be reached is only a miss", async () => {
    const cache = sourceCacheFor(broken, () => new MemoryCache(), () => new MemoryCache());
    await cache.set("cl:x", 1, 60);
    expect(await new LayeredCache(new MemoryCache(), cache).get("cl:missing")).toBeUndefined();
  });

  it("the app's source cache uses the database only when asked (SPECTOR_SOURCE_CACHE=database) and the firm database is on", () => {
    expect(sourceCacheQueryable({ NODE_ENV: "development" })).toBeNull();
    expect(sourceCacheQueryable({ ...OFF, SPECTOR_SOURCE_CACHE: "database" })).toBeNull();
    expect(sourceCacheQueryable({ NODE_ENV: "development", SPECTOR_SOURCE_CACHE: "database" })).not.toBeNull();
  });

  it("the case index sits in the source cache's database, and there is none without it", () => {
    expect(appCaseIndex({ NODE_ENV: "development" })).toBeNull();
    expect(appCaseIndex({ ...OFF, SPECTOR_SOURCE_CACHE: "database" })).toBeNull();
    expect(appCaseIndex({ NODE_ENV: "development", SPECTOR_SOURCE_CACHE: "database" })).toBeInstanceOf(PostgresCaseIndex);
    expect(appCaseText({ NODE_ENV: "development" })).toBeNull();
    expect(appCaseText({ NODE_ENV: "development", SPECTOR_SOURCE_CACHE: "database" })).not.toBeNull();
    // Its own database when one is named (nothing connects until a search is run). A URL that cannot be used
    // falls back to the case index's database, which is none here.
    expect(appCaseText({ NODE_ENV: "development", SPECTOR_CASE_TEXT_DATABASE_URL: "postgres://u:p@127.0.0.1:5999/caselaw" })).not.toBeNull();
    expect(appCaseText({ NODE_ENV: "development", SPECTOR_CASE_TEXT_DATABASE_URL: "not a url" })).toBeNull();
    // The names and citations are read from the case-law database too when one is named, with or without the firm's.
    expect(appCaseIndex({ NODE_ENV: "development", SPECTOR_CASE_TEXT_DATABASE_URL: "postgres://u:p@127.0.0.1:5999/caselaw" })).toBeInstanceOf(PostgresCaseIndex);
    expect(appCaseIndex({ NODE_ENV: "development", SPECTOR_CASE_TEXT_DATABASE_URL: "not a url" })).toBeNull();
  });

  it("with the firm database off, the app's run counter is the in-memory one", async () => {
    const counter = appRunCounter(1, OFF);
    expect(counter).not.toBeInstanceOf(PostgresDailyRunCounter);
    expect(await counter.tryStart()).toBe(true);
    expect(await counter.tryStart()).toBe(false);
  });
});

describe("on the local firm database", () => {
  const env = { NODE_ENV: "development", SPECTOR_DATA_DIR: process.env.SPECTOR_DATA_DIR, ...FILE };

  it("the app's run counter and the chosen database ledger work end to end", async () => {
    const counter = appRunCounter(2, env);
    expect(counter).toBeInstanceOf(PostgresDailyRunCounter);
    const day = new Date("2026-12-06T12:00:00Z");
    expect([await counter.tryStart(day), await counter.tryStart(day), await counter.tryStart(day)]).toEqual([true, true, false]);

    const dbEnv = { ...env, SPECTOR_SPEND_STORE: "database" };
    chooseAppSpendStore(dbEnv);
    const call = () => meteredCall(undefined, { model: PROVIDER_MODELS.opus, estimate }, async () => "ok", () => [usage]);
    // Not created yet: refused, with how to create it.
    const err = await call().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SpendCapReached);
    expect((err as Error).message).toMatch(/SPEND_RESET_CONFIRMED=yes/);
    const ledger = (await processSpendStore()) as PostgresSpendLedger;
    await ledger.reset({ SPEND_RESET_CONFIRMED: "yes" }, { capUsd: 10 });
    expect(await call()).toBe("ok");
    const s = await ledger.status();
    expect(s.calls).toBe(1);
    expect(s.reservedUsd).toBe(0);
    expect(s.spentUsd).toBeGreaterThan(0);
    const db = await localDbFromEnv(env);
    const rows = await db!.asServer((q) => q.query<{ key: string }>("select key from public.spend_entries"));
    expect(rows.rows).toEqual([{ key: "top" }]);
  }, 180_000);
});
