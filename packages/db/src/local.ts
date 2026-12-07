import type { PGlite, Transaction } from "@electric-sql/pglite";
import { acquireLock } from "./lock";
import { applyMigrations } from "./migrate";
import type { Queryable, SpectorDb } from "./types";

/** The local database, plus the migrations it applied when it opened. */
export interface LocalDb extends SpectorDb {
  readonly applied: string[];
}

function queryable(tx: Transaction): Queryable {
  return {
    async query<T>(sql: string, params?: unknown[]) {
      const r = await tx.query<T>(sql, params);
      return { rows: r.rows, affectedRows: r.affectedRows };
    },
  };
}

/** `SpectorDb` over an open PGlite (the local database and the tests). Closing it closes PGlite. */
export function spectorDbOver(pg: PGlite): SpectorDb {
  return {
    asMember(userId, fn) {
      return pg.transaction(async (tx) => {
        await tx.exec("set local role authenticated");
        await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
        return fn(queryable(tx));
      });
    },
    asServer(fn) {
      return pg.transaction(async (tx) => fn(queryable(tx)));
    },
    close: () => pg.close(),
  };
}

/**
 * PGlite and pgvector, loaded at run time and never bundled: they find their WebAssembly and extension
 * files next to their own modules, which a bundler would move. (The web app depends on both directly so
 * Node can resolve them from its build output.)
 */
async function loadPGlite() {
  const [{ PGlite }, { vector }] = await Promise.all([
    import(/* webpackIgnore: true */ "@electric-sql/pglite"),
    import(/* webpackIgnore: true */ "@electric-sql/pglite-pgvector"),
  ]);
  return { PGlite, vector };
}

/**
 * Opens (creating if needed) the local Postgres in `dataDir` and applies the migrations in `migrationsDir`.
 * PGlite is one process: `<dataDir>.lock` holds the opener's pid, and a second opener is refused while
 * that process is alive (in this process too). Taking the lock is one atomic step (see `acquireLock`); a
 * lock left by a process that has gone is replaced.
 */
export async function openLocalDb(dataDir: string, migrationsDir: string): Promise<LocalDb> {
  const release = acquireLock(`${dataDir}.lock`);
  process.once("exit", release);

  let pg: PGlite;
  let applied: string[];
  try {
    const { PGlite, vector } = await loadPGlite();
    pg = await PGlite.create(dataDir, { extensions: { vector } });
    applied = await applyMigrations(pg, migrationsDir);
  } catch (err) {
    release();
    throw err;
  }

  const db = spectorDbOver(pg);
  return {
    applied,
    asMember: db.asMember,
    asServer: db.asServer,
    async close() {
      try {
        await pg.close();
      } finally {
        release();
        process.removeListener("exit", release);
      }
    },
  };
}
