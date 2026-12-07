import type { Queryable, SpectorDb } from "../types";

/**
 * A `Queryable` for the shared stores: each statement runs on its own as the server (`asServer`), so a store's
 * one-statement rules commit on their own. `db` may be a finder, called on each statement (the app's local
 * firm database is opened on first use); a finder that finds none is an error, which each store answers in its
 * own way (the ledger and the counter refuse, the cache misses).
 */
export function serverQueryable(db: SpectorDb | (() => Promise<SpectorDb | null>)): Queryable {
  return {
    async query<T>(sql: string, params?: unknown[]) {
      const found = typeof db === "function" ? await db() : db;
      if (!found) throw new Error("The firm database is off, so the shared store is unavailable.");
      return found.asServer((q) => q.query<T>(sql, params));
    },
  };
}
