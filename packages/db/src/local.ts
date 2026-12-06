import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { PGlite, Transaction } from "@electric-sql/pglite";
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

/** True when a process with this pid is running (a pid we may not signal is running too). */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

function heldBy(lockPath: string): number | null {
  try {
    const pid = Number.parseInt(readFileSync(lockPath, "utf8").trim(), 10);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

/**
 * Opens (creating if needed) the local Postgres in `dataDir` and applies the migrations in `migrationsDir`.
 * PGlite is one process: `<dataDir>.lock` holds the opener's pid, and a second opener is refused while
 * that process is alive (in this process too). A lock left by a process that has gone is replaced.
 */
export async function openLocalDb(dataDir: string, migrationsDir: string): Promise<LocalDb> {
  const lockPath = `${dataDir}.lock`;
  mkdirSync(dirname(dataDir), { recursive: true });
  const holder = heldBy(lockPath);
  if (holder !== null && alive(holder)) {
    throw new Error(`Another Spector server is using the local database (pid ${holder}). Stop it first.`);
  }
  writeFileSync(lockPath, String(process.pid));

  const release = () => {
    try {
      if (heldBy(lockPath) === process.pid) unlinkSync(lockPath);
    } catch {
      // Already gone.
    }
  };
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
