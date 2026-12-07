import "server-only";
import {
  defaultSpendLedger,
  parseSpendCap,
  SpendCapReached,
  chooseProcessSpendStore,
  type SpendStatus,
  type SpendStore,
} from "@spector/brain";
import { PostgresDailyRunCounter, PostgresSourceCache, PostgresSpendLedger, serverQueryable, type Queryable } from "@spector/db";
import { LayeredCache, SOURCE_CACHE_SCHEMA, type SourceCache } from "@spector/sources";
import { memoryDailyRunCounter, type DailyRunCounter } from "./checks-server";
import { localDbFromEnv } from "./local-db";
import { foundationOn } from "./member";

/**
 * Which store holds the spend ledger, the daily run count and the source cache. Each `…For` function picks from
 * what it is given: a `Queryable` (a database every instance shares) or none (this machine's store). Today the
 * only database is the local firm database, so this exercises the shared path on this computer; a hosted
 * database is a go-live step. Production refusals are unchanged: `durableRunCounter` stays null there, and the
 * spend ledger in a production deployment is still the file ledger unless the database is chosen and present.
 */

type Env = Record<string, string | undefined>;

/** The local firm database as a server `Queryable`, opened on first use; null when it is off. */
function firmQueryable(env: Env): Queryable | null {
  return foundationOn(env) ? serverQueryable(() => localDbFromEnv(env)) : null;
}

// ---------------------------------------------------------------------------------------------
// Spend ledger

/** A store that refuses every call: the database ledger was asked for and cannot be used. */
function refusingSpendStore(why: string, env: Env): SpendStore {
  const refuse = () => new SpendCapReached("ledger_unavailable", `The spend ledger is unavailable: ${why}`);
  return {
    reserve: async () => {
      throw refuse();
    },
    settle: async () => {
      throw refuse();
    },
    release: async () => {
      throw refuse();
    },
    status: async (): Promise<SpendStatus> => ({
      initialized: false,
      damaged: refuse().message,
      storedCapUsd: null,
      envCapUsd: parseSpendCap(env.SPECTOR_SPEND_CAP_USD),
      capUsd: null,
      spentUsd: 0,
      reservedUsd: 0,
      remainingUsd: 0,
      calls: 0,
      file: "database",
      history: [],
    }),
  };
}

/**
 * The spend ledger. SPECTOR_SPEND_STORE unset (or "file"): the file ledger, shared today with the evals runner
 * and every worktree, and the default. "database": the database ledger on `q`; with no database, or any other
 * value, every call is refused (never a quiet fall back to another total).
 */
export function spendStoreFor(q: Queryable | null, env: Env = process.env): SpendStore {
  const choice = env.SPECTOR_SPEND_STORE?.trim() ?? "";
  if (choice === "" || choice === "file") return defaultSpendLedger(env);
  if (choice !== "database") return refusingSpendStore('SPECTOR_SPEND_STORE must be "file" or "database".', env);
  if (!q) return refusingSpendStore('SPECTOR_SPEND_STORE is "database" but no database is configured.', env);
  return new PostgresSpendLedger(q, {
    envCapUsd: parseSpendCap(env.SPECTOR_SPEND_CAP_USD),
    refuse: (reason, detail) => new SpendCapReached(reason, detail),
  });
}

/** Makes every model call in this process that has no ledger of its own reserve in `spendStoreFor`'s choice. */
export function chooseAppSpendStore(env: Env = process.env): void {
  chooseProcessSpendStore(() => spendStoreFor(env.SPECTOR_SPEND_STORE?.trim() === "database" ? firmQueryable(env) : null, env));
}

// ---------------------------------------------------------------------------------------------
// Daily run count

/** The daily run cap: the database counter on `q`, else the in-memory one (one server instance only). */
export function runCounterFor(q: Queryable | null, cap: number): DailyRunCounter {
  return q ? new PostgresDailyRunCounter(q, { cap }) : memoryDailyRunCounter(cap);
}

/** The app's counter: on the local firm database when it is on. A database it cannot reach refuses the run (throws). */
export function appRunCounter(cap: number, env: Env = process.env): DailyRunCounter {
  return runCounterFor(firmQueryable(env), cap);
}

// ---------------------------------------------------------------------------------------------
// Source cache

/** The source cache: `front` (memory) before the database cache on `q`, else this machine's cache (`local`). */
export function sourceCacheFor(q: Queryable | null, front: () => SourceCache, local: () => SourceCache): SourceCache {
  return q ? new LayeredCache(front(), new PostgresSourceCache(q, { schema: SOURCE_CACHE_SCHEMA })) : local();
}

/**
 * The database for the app's source cache: the local firm database when it is on and SPECTOR_SOURCE_CACHE is
 * "database"; otherwise none, and the cache stays memory plus local disk.
 */
export function sourceCacheQueryable(env: Env = process.env): Queryable | null {
  return env.SPECTOR_SOURCE_CACHE?.trim() === "database" ? firmQueryable(env) : null;
}

/** Deletes expired database cache rows in the background; never fails. */
export function pruneSharedSourceCache(q: Queryable): void {
  new PostgresSourceCache(q, { schema: SOURCE_CACHE_SCHEMA }).prune().catch(() => undefined);
}
