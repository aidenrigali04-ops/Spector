import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { auditorStandInEnabled, BrainError, SpendLedger } from "@spector/brain";
import { openLocalDb, PostgresDailyRunCounter, PostgresSpendLedger, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Production gates (Phase B): live model calls and checks run in a production deployment only with the hosted
 * database configured, its run counter, and its spend ledger existing with a cap. Fixture mode, the local database,
 * local sign-in, the auditor stand-in and a written session secret stay refused there.
 */

vi.mock("workflow/api", () => ({ getRun: vi.fn() }));

// The hosted database, played by a local Postgres on disk: nothing here connects to a hosted project.
let fake: SpectorDb | null = null;
vi.mock("./db", () => ({
  firmDbOn: (env: Record<string, string | undefined>) => Boolean(env.SPECTOR_DATABASE_URL?.trim()),
  firmDbFromEnv: async () => fake,
}));

const { checksEnabled, fixtureModeEnabled, navFeatures } = await import("./checks-server");
const { appRunCounter, chatTurnCounter, liveChatRefusal, productionLiveRefusal, spendStoreFor } = await import("./shared-stores");
const { citeCheckDeps } = await import("./checks-deps");
const { localDbOn } = await import("./local-db");
const { foundationOn, localSignInAllowed } = await import("./member");
const { sessionSecret } = await import("./session");

const MIGRATIONS = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));
const HOSTED = "postgresql://db.invalid:6543/postgres";
const PROD = { NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production", SPECTOR_CHECKS_ENABLED: "true" };
const PROD_HOSTED = { ...PROD, SPECTOR_DATABASE_URL: HOSTED, SPECTOR_SPEND_CAP_USD: "25" };
const LIVE_KEYS = {
  SPECTOR_VERIFY_URL: "http://127.0.0.1:9",
  SPECTOR_VERIFY_KEY: "k".repeat(32),
  ANTHROPIC_API_KEY: "test",
  GEMINI_API_KEY: "test",
  GEMINI_AUDITOR_MODEL: "test",
};

let dir: string;
let local: SpectorDb;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-gates-"));
  local = await openLocalDb(join(dir, "db"), MIGRATIONS);
}, 60_000);

afterAll(async () => {
  await local.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("checks in production need the hosted run counter", () => {
  it("are off without the hosted database, or with a URL that isn't postgres, and on with it", () => {
    expect(checksEnabled(PROD)).toBe(false);
    expect(checksEnabled({ ...PROD, SPECTOR_DATABASE_URL: "https://example.com" })).toBe(false);
    expect(checksEnabled(PROD_HOSTED)).toBe(true);
  });

  it("the run counter refuses without the hosted database and is the database's with it", async () => {
    await expect(appRunCounter(5, PROD).tryStart()).rejects.toThrow(/run counter/);
    expect(appRunCounter(5, PROD_HOSTED)).toBeInstanceOf(PostgresDailyRunCounter);
  });
});

describe("the spend ledger in production", () => {
  it("refuses unless it is the hosted database's (the file ledger is never used there)", async () => {
    for (const env of [PROD, { ...PROD, SPECTOR_SPEND_STORE: "file" }, { ...PROD, SPECTOR_SPEND_STORE: "database" }]) {
      const store = spendStoreFor(null, env);
      expect(store).not.toBeInstanceOf(SpendLedger);
      await expect(store.reserve("top", 0.01)).rejects.toMatchObject({ reason: "ledger_unavailable" });
    }
    const q = { query: async () => ({ rows: [] }) };
    expect(spendStoreFor(q, PROD_HOSTED)).toBeInstanceOf(PostgresSpendLedger);
    await expect(spendStoreFor(q, { ...PROD_HOSTED, SPECTOR_SPEND_STORE: "file" }).reserve("top", 0.01)).rejects.toMatchObject({
      reason: "ledger_unavailable",
    });
  });

  it("with the hosted database anywhere, the ledger is the database's", () => {
    expect(spendStoreFor({ query: async () => ({ rows: [] }) }, { SPECTOR_DATABASE_URL: HOSTED })).toBeInstanceOf(PostgresSpendLedger);
  });
});

describe("productionLiveRefusal", () => {
  it("is null outside a production deployment", async () => {
    expect(await productionLiveRefusal({ NODE_ENV: "development" })).toBeNull();
  });

  it("names each missing piece, and is null only when all hold", async () => {
    expect(await productionLiveRefusal(PROD)).toBe("the hosted database is not configured");
    fake = null;
    expect(await productionLiveRefusal(PROD_HOSTED)).toBe("the spend ledger is unusable");
    fake = local;
    expect(await productionLiveRefusal(PROD_HOSTED)).toBe("the spend ledger does not exist");
    const ledger = spendStoreFor({ query: (sql, params) => local.asServer((q) => q.query(sql, params)) }, PROD_HOSTED) as PostgresSpendLedger;
    await ledger.reset({ SPEND_RESET_CONFIRMED: "yes" }, { capUsd: 10 });
    expect(await productionLiveRefusal({ ...PROD_HOSTED, SPECTOR_SPEND_CAP_USD: "" })).toBe("the spend ledger has no cap");
    expect(await productionLiveRefusal({ ...PROD_HOSTED, SPECTOR_SPEND_STORE: "file" })).toBe("the spend ledger is not the database's");
    expect(await productionLiveRefusal(PROD_HOSTED)).toBeNull();
  });

  it("stops a live check's steps before any model is built", async () => {
    fake = null;
    const ctx = { runId: "wrun_gate", spectorModel: "anton-3", maxCitations: 5, treatmentWaitCapSeconds: 0, today: "2026-12-07" };
    const err = await citeCheckDeps(ctx as never, { ...PROD_HOSTED, ...LIVE_KEYS }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BrainError);
    expect((err as Error).message).toMatch(/spend ledger is unusable/);
  });
});

describe("what stays refused in production", () => {
  it("fixture mode", () => {
    expect(() => fixtureModeEnabled({ ...PROD, SPECTOR_FIXTURE_MODE: "true" })).toThrow(/refused in production/);
  });

  it("the local database and local sign-in, with or without the hosted database", () => {
    for (const env of [PROD, PROD_HOSTED]) {
      expect(localDbOn(env)).toBe(false);
      expect(localSignInAllowed(env, "localhost:3000")).toBe(false);
      expect(navFeatures(env).chatOn).toBe(false);
    }
    // The firm screens are the hosted database's, with real sign-in.
    expect(foundationOn(PROD)).toBe(false);
    expect(foundationOn(PROD_HOSTED)).toBe(true);
    expect(navFeatures(PROD_HOSTED).foundation).toBe(true);
  });

  it("the hosted database turns the local one off in development too (one firm database per process)", () => {
    expect(localDbOn({ NODE_ENV: "development" })).toBe(true);
    expect(localDbOn({ NODE_ENV: "development", SPECTOR_DATABASE_URL: HOSTED })).toBe(false);
    expect(localSignInAllowed({ NODE_ENV: "development", SPECTOR_DATABASE_URL: HOSTED }, "localhost:3000")).toBe(false);
  });

  it("the auditor stand-in", () => {
    expect(() => auditorStandInEnabled({ ...PROD, SPECTOR_AUDITOR_STAND_IN: "same-family" })).toThrow(/refused in production/);
  });

  it("a session secret written to disk: a server needs SPECTOR_SESSION_SECRET", () => {
    expect(() => sessionSecret(PROD, dir)).toThrow(/SPECTOR_SESSION_SECRET/);
    expect(sessionSecret({ ...PROD, SPECTOR_SESSION_SECRET: "s".repeat(40) }, dir)).toBe("s".repeat(40));
  });
});

describe("live chat and its daily limit", () => {
  const LIVE = { SPECTOR_CHAT_LIVE: "true" };
  const A = "0A000000-0000-4000-8000-00000000000A";
  const B = "0b000000-0000-4000-8000-00000000000b";

  it("a member's questions are counted in the database, per member, and stop at the limit", async () => {
    fake = local;
    const env = { NODE_ENV: "development", SPECTOR_DATABASE_URL: HOSTED };
    const now = new Date("2026-12-07T12:00:00Z");
    const a = chatTurnCounter({ userId: A }, 2, env);
    expect(a).toBeInstanceOf(PostgresDailyRunCounter);
    expect([await a.tryStart(now), await a.tryStart(now), await a.tryStart(now)]).toEqual([true, true, false]);
    expect(await chatTurnCounter({ userId: B }, 2, env).tryStart(now)).toBe(true);
    // A new UTC day starts again; a limit of 0 stops every question.
    expect(await a.tryStart(new Date("2026-12-08T00:00:01Z"))).toBe(true);
    expect(await chatTurnCounter({ userId: B }, 0, env).tryStart(now)).toBe(false);
    const scopes = await local.asServer((q) => q.query<{ scope: string }>("select scope from public.daily_run_counts where scope like 'chat:%' order by scope"));
    expect(scopes.rows.map((r) => r.scope)).toEqual([`chat:${A.toLowerCase()}`, `chat:${A.toLowerCase()}`, `chat:${B}`]);
  });

  it("is never counted in memory: no firm database, or production without the hosted one, refuses", async () => {
    await expect(chatTurnCounter({ userId: A }, 5, PROD).tryStart()).rejects.toThrow(/run counter/);
    await expect(chatTurnCounter({ userId: A }, 5, { NODE_ENV: "production" }).tryStart()).rejects.toThrow(/run counter/);
  });

  it("liveChatRefusal: off unless configured, then the hosted ledger with a cap, in production and out", async () => {
    expect(await liveChatRefusal(PROD_HOSTED)).toBe("live chat is not configured");
    expect(await liveChatRefusal({ ...PROD_HOSTED, ...LIVE, SPECTOR_SPEND_CAP_USD: "" })).toBe("live chat is not configured");
    expect(await liveChatRefusal({ ...PROD_HOSTED, ...LIVE, SPECTOR_FIXTURE_MODE: "true" })).toBe("live chat is not configured");
    fake = null;
    expect(await liveChatRefusal({ ...PROD_HOSTED, ...LIVE })).toBe("the spend ledger is unusable");
    expect(await liveChatRefusal({ NODE_ENV: "development", SPECTOR_DATABASE_URL: HOSTED, SPECTOR_SPEND_CAP_USD: "25", ...LIVE })).toBe(
      "the spend ledger is unusable",
    );
    fake = local;
    const ledger = spendStoreFor({ query: (sql, params) => local.asServer((q) => q.query(sql, params)) }, PROD_HOSTED) as PostgresSpendLedger;
    await ledger.reset({ SPEND_RESET_CONFIRMED: "yes" }, { capUsd: 10 });
    expect(await liveChatRefusal({ ...PROD_HOSTED, ...LIVE })).toBeNull();
    expect(await liveChatRefusal({ NODE_ENV: "development", SPECTOR_DATABASE_URL: HOSTED, SPECTOR_SPEND_CAP_USD: "25", ...LIVE })).toBeNull();
  });
});

describe("the connector in production", () => {
  it("is off without its own flag, and without the hosted run counter even when asked for", async () => {
    const { connectorOn } = await import("./connector/settings");
    expect(connectorOn(PROD_HOSTED)).toBe(false);
    expect(connectorOn({ ...PROD, SPECTOR_CONNECTOR: "true" })).toBe(false);
    expect(connectorOn({ ...PROD_HOSTED, SPECTOR_CONNECTOR: "true" })).toBe(true);
  });

  it("a link's daily counter refuses without the hosted database: never an in-memory count", async () => {
    const { connectorRunCounter } = await import("./shared-stores");
    await expect(connectorRunCounter("l1", 5, { ...PROD, SPECTOR_CONNECTOR: "true" }).tryStart()).rejects.toThrow();
  });
});
