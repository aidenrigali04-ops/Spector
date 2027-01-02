import "server-only";
import {
  defaultSpendLedger,
  parseSpendCap,
  SpendCapReached,
  chooseProcessSpendStore,
  type SpendStatus,
  type SpendStore,
} from "@spector/brain";
import { PostgresCaseIndex,
  hostedSql, PostgresCaseText, PostgresCourtDockets, PostgresDailyRunCounter, PostgresLawText, PostgresSourceCache, PostgresSpendLedger, serverQueryable, type Queryable } from "@spector/db";
import { LayeredCache, SOURCE_CACHE_SCHEMA, type SourceCache } from "@spector/sources";
import { chatLiveConfigured, isProductionDeployment, memoryDailyRunCounter, type DailyRunCounter } from "./checks-server";
import { firmDbFromEnv } from "./db";
import { hostedDbAsked, hostedDbConfigured } from "./env";
import { foundationOn } from "./member";

/**
 * Which store holds the spend ledger, the daily run count and the source cache. Each `…For` function picks from
 * what it is given: a `Queryable` (a database every instance shares) or none (this machine's store). The database
 * is the app's firm database (`firmDbFromEnv`): the hosted one when SPECTOR_DATABASE_URL is set, and then all three
 * stores are on it; otherwise the local one in development. In a production deployment only the hosted database
 * will do: without it the ledger and the run counter refuse (and `checksEnabled` keeps checks off).
 */

type Env = Record<string, string | undefined>;

/** The firm database as a server `Queryable`, opened on first use; null when there is none (`foundationOn`, which is `firmDbOn`). */
function firmQueryable(env: Env): Queryable | null {
  return foundationOn(env) ? serverQueryable(() => firmDbFromEnv(env)) : null;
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
 * The spend ledger. With the hosted database (SPECTOR_DATABASE_URL), the database ledger on `q`, and
 * SPECTOR_SPEND_STORE may only be unset or "database". Otherwise SPECTOR_SPEND_STORE unset (or "file"): the file
 * ledger, shared with the evals runner and every worktree; "database": the database ledger on `q`. In a production
 * deployment only the hosted database's ledger will do. Anything else refuses every call (never a quiet fall back
 * to another total).
 */
export function spendStoreFor(q: Queryable | null, env: Env = process.env): SpendStore {
  const asked = env.SPECTOR_SPEND_STORE?.trim() ?? "";
  if (isProductionDeployment(env) && !hostedDbConfigured(env)) {
    return refusingSpendStore("a production deployment keeps its ledger in the hosted database, and none is configured.", env);
  }
  if (hostedDbAsked(env) && asked !== "" && asked !== "database") {
    return refusingSpendStore('the hosted database holds the ledger, so SPECTOR_SPEND_STORE must be unset or "database".', env);
  }
  const choice = hostedDbAsked(env) ? "database" : asked;
  if (choice === "" || choice === "file") return defaultSpendLedger(env);
  if (choice !== "database") return refusingSpendStore('SPECTOR_SPEND_STORE must be "file" or "database".', env);
  if (!q) return refusingSpendStore('SPECTOR_SPEND_STORE is "database" but no database is configured.', env);
  return new PostgresSpendLedger(q, {
    envCapUsd: parseSpendCap(env.SPECTOR_SPEND_CAP_USD),
    refuse: (reason, detail) => new SpendCapReached(reason, detail),
  });
}

/** The store `spendStoreFor` picks for this environment: the firm database's ledger when it is the one asked for. */
function appSpendStore(env: Env): SpendStore {
  const database = hostedDbAsked(env) || env.SPECTOR_SPEND_STORE?.trim() === "database";
  return spendStoreFor(database ? firmQueryable(env) : null, env);
}

/** Makes every model call in this process that has no ledger of its own reserve in `spendStoreFor`'s choice. */
export function chooseAppSpendStore(env: Env = process.env): void {
  chooseProcessSpendStore(() => appSpendStore(env));
}

// ---------------------------------------------------------------------------------------------
// Daily run count

/** The daily run cap: the database counter on `q`, else the in-memory one (one server instance only). */
export function runCounterFor(q: Queryable | null, cap: number): DailyRunCounter {
  return q ? new PostgresDailyRunCounter(q, { cap }) : memoryDailyRunCounter(cap);
}

/** A counter that refuses every run: a production deployment with no shared counter. */
const refusingRunCounter: DailyRunCounter = {
  tryStart: async () => {
    throw new Error("No run counter every instance shares is configured.");
  },
};

/**
 * The app's counter: on the firm database when there is one (the hosted database's in production). A database it
 * cannot reach refuses the run (throws), and so does a production deployment without the hosted database.
 */
export function appRunCounter(cap: number, env: Env = process.env): DailyRunCounter {
  if (isProductionDeployment(env) && !hostedDbConfigured(env)) return refusingRunCounter;
  return runCounterFor(firmQueryable(env), cap);
}

/** The scope one member's chat questions are counted under in `daily_run_counts`. */
export const chatTurnScope = (userId: string): string => `chat:${userId.trim().toLowerCase()}`;

/**
 * A member's daily chat questions: the firm database's counter, scoped to the member (`chatTurnScope`). Refuses every
 * question (throws) with no firm database, and in a production deployment without the hosted one; a database it
 * cannot reach refuses too. Never in memory: a per-instance count is no limit.
 */
export function chatTurnCounter(member: { userId: string }, cap: number, env: Env = process.env): DailyRunCounter {
  if (isProductionDeployment(env) && !hostedDbConfigured(env)) return refusingRunCounter;
  const q = firmQueryable(env);
  return q ? new PostgresDailyRunCounter(q, { cap, scope: chatTurnScope(member.userId) }) : refusingRunCounter;
}

/** The scope one connector link's checks are counted under in `daily_run_counts`. */
export const linkRunScope = (linkId: string): string => `connector:${linkId}`;

/**
 * One connector link's daily checks, on top of the site's cap: the firm database's counter, scoped to the link.
 * Never in memory, and refusing where `chatTurnCounter` refuses.
 */
export function connectorRunCounter(linkId: string, cap: number, env: Env = process.env): DailyRunCounter {
  return scopedRunCounter(linkRunScope(linkId), cap, env);
}

/** The scope every demo link's checks are counted under together. */
export const DEMO_RUN_SCOPE = "connector:demo";

/** All demo links' daily checks together, so the free demo can never use up the site's daily cap. */
export function connectorDemoCounter(cap: number, env: Env = process.env): DailyRunCounter {
  return scopedRunCounter(DEMO_RUN_SCOPE, cap, env);
}

function scopedRunCounter(scope: string, cap: number, env: Env): DailyRunCounter {
  if (isProductionDeployment(env) && !hostedDbConfigured(env)) return refusingRunCounter;
  const q = firmQueryable(env);
  return q ? new PostgresDailyRunCounter(q, { cap, scope }) : refusingRunCounter;
}

// ---------------------------------------------------------------------------------------------
// Source cache

/** The source cache: `front` (memory) before the database cache on `q`, else this machine's cache (`local`). */
export function sourceCacheFor(q: Queryable | null, front: () => SourceCache, local: () => SourceCache): SourceCache {
  return q ? new LayeredCache(front(), new PostgresSourceCache(q, { schema: SOURCE_CACHE_SCHEMA })) : local();
}

/**
 * The database for the app's source cache: the hosted database whenever it is configured; the local firm database
 * when it is on and SPECTOR_SOURCE_CACHE is "database"; otherwise none, and the cache stays memory plus local disk.
 */
export function sourceCacheQueryable(env: Env = process.env): Queryable | null {
  return hostedDbAsked(env) || env.SPECTOR_SOURCE_CACHE?.trim() === "database" ? firmQueryable(env) : null;
}

/**
 * The case index (CourtListener's bulk files, `case_index_*`) for the checks: in the case-law database when
 * SPECTOR_CASE_TEXT_DATABASE_URL names one (it holds the same names and citations beside the opinions, so the firm
 * database need not), else in the same database as the source cache, or none. An index that is not loaded, or
 * cannot be reached, answers nothing and every citation goes to the live API as before.
 */
export function appCaseIndex(env: Env = process.env): PostgresCaseIndex | null {
  const q = caseTextQueryable(env) ?? sourceCacheQueryable(env);
  return q ? new PostgresCaseIndex(q) : null;
}

/**
 * How long one statement on the case-law database may run. A search on very common words ("summary judgment")
 * or on text not yet in memory can run for minutes (measured on the full load, 2026-12-30); past this the store
 * answers nothing and the search goes to the live source, which is what happened before the store existed.
 */
export const CASE_TEXT_STATEMENT_MS = 10_000;

/** The case-law database's pool, kept for the life of the process (one per URL). */
let caseTextPool: { url: string; q: Queryable } | undefined;

/** The case-law database (SPECTOR_CASE_TEXT_DATABASE_URL: public case law only, no firm data), or null when unset or unusable. */
function caseTextQueryable(env: Env): Queryable | null {
  const url = env.SPECTOR_CASE_TEXT_DATABASE_URL?.trim();
  if (!url) return null;
  if (caseTextPool?.url !== url) {
    try {
      // A cite check looks its citations up side by side while a search may be running.
      const sql = hostedSql(url, { max: 4 });
      caseTextPool = {
        url,
        q: {
          // Each statement in its own transaction, so the time limit holds through a pooler that shares connections.
          async query<T>(text: string, params: unknown[] = []) {
            const rows = await sql.begin(async (tx) => {
              await tx.unsafe(`set local statement_timeout = ${CASE_TEXT_STATEMENT_MS}`);
              return tx.unsafe(text, params as never[]);
            });
            return { rows: rows as unknown as T[] };
          },
        },
      };
    } catch {
      return null;
    }
  }
  return caseTextPool.q;
}

/**
 * Opinion text (`case_index_opinions`) for Research: in the case-law database when SPECTOR_CASE_TEXT_DATABASE_URL
 * names one (the text is too large for the firm database), else in the same database as the case index, or none.
 * A store that is not loaded answers nothing and every search goes to the live API as before.
 */
export function appCaseText(env: Env = process.env): PostgresCaseText | null {
  const q = caseTextQueryable(env) ?? sourceCacheQueryable(env);
  return q ? new PostgresCaseText(q) : null;
}

/**
 * The text of the law (`law_sections`: the United States Code) for the cite check, in the case-law database
 * when SPECTOR_CASE_TEXT_DATABASE_URL names one, else in the same database as the source cache, or none. A
 * body of law that is not loaded answers nothing and a statute citation is left unchecked, as before.
 */
export function appLawText(env: Env = process.env): PostgresLawText | null {
  const q = caseTextQueryable(env) ?? sourceCacheQueryable(env);
  return q ? new PostgresLawText(q) : null;
}

/**
 * The federal courts' case list (`court_dockets`), in the same database as the text of the law, or none. A
 * list that is not loaded answers nothing.
 */
export function appCourtDockets(env: Env = process.env): PostgresCourtDockets | null {
  const q = caseTextQueryable(env) ?? sourceCacheQueryable(env);
  return q ? new PostgresCourtDockets(q) : null;
}

// ---------------------------------------------------------------------------------------------
// Production gate

/**
 * Why live model calls and checks may not run in this production deployment, or null when they may (and always
 * outside a production deployment). All must hold: the hosted database is configured, the run counter is its
 * counter, and its spend ledger exists with a cap (stored, and SPECTOR_SPEND_CAP_USD). Read on each run start.
 */
export async function productionLiveRefusal(env: Env = process.env): Promise<string | null> {
  if (!isProductionDeployment(env)) return null;
  if (!hostedDbConfigured(env)) return "the hosted database is not configured";
  if (!(appRunCounter(1, env) instanceof PostgresDailyRunCounter)) return "the run counter is not the database's";
  return databaseLedgerRefusal(env);
}

/** Why the database spend ledger may not take live calls (not the store asked for, unusable, missing, no cap), or null. */
async function databaseLedgerRefusal(env: Env): Promise<string | null> {
  const store = appSpendStore(env);
  if (!(store instanceof PostgresSpendLedger)) return "the spend ledger is not the database's";
  try {
    const s = await store.status();
    if (s.damaged) return "the spend ledger is unusable";
    if (!s.initialized) return "the spend ledger does not exist";
    if (s.capUsd === null) return "the spend ledger has no cap";
  } catch {
    return "the spend ledger could not be read";
  }
  return null;
}

/**
 * Why a live chat turn may not start, or null when it may, in any environment: live chat is configured
 * (`chatLiveConfigured`: SPECTOR_CHAT_LIVE, the hosted database, its ledger with a cap), every production gate holds
 * (`productionLiveRefusal`), and the hosted ledger exists with a cap. Read on each turn, before it is counted.
 */
export async function liveChatRefusal(env: Env = process.env): Promise<string | null> {
  if (!chatLiveConfigured(env)) return "live chat is not configured";
  // In production `productionLiveRefusal` also reads the ledger; elsewhere only the ledger is read.
  return isProductionDeployment(env) ? productionLiveRefusal(env) : databaseLedgerRefusal(env);
}

/** Deletes expired database cache rows in the background; never fails. */
export function pruneSharedSourceCache(q: Queryable): void {
  new PostgresSourceCache(q, { schema: SOURCE_CACHE_SCHEMA }).prune().catch(() => undefined);
}
