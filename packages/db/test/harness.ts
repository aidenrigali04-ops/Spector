import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

const MIGRATIONS_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const SHIM = fileURLToPath(new URL("./supabase-shim.sql", import.meta.url));

const migrations = () =>
  readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

async function apply(db: PGlite, files: string[]): Promise<void> {
  for (const file of files) {
    try {
      await db.exec(readFileSync(MIGRATIONS_DIR + file, "utf8"));
    } catch (err) {
      throw new Error(`Migration ${file} failed: ${(err as Error).message}`, { cause: err });
    }
  }
}

/** A fresh in-memory Postgres with the Supabase shim and every migration applied, in order. */
export async function createTestDb(): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { vector } });
  await db.exec(readFileSync(SHIM, "utf8"));
  await apply(db, migrations());
  return db;
}

/**
 * A database as it stood before the migration `file`, and a way to apply that one and the rest: to
 * test a backfill on rows written the old way.
 */
export async function createTestDbBefore(file: string): Promise<{ db: PGlite; applyRest: () => Promise<void> }> {
  const all = migrations();
  const at = all.indexOf(file);
  if (at < 0) throw new Error(`No migration named ${file}`);
  const db = await PGlite.create({ extensions: { vector } });
  await db.exec(readFileSync(SHIM, "utf8"));
  await apply(db, all.slice(0, at));
  return { db, applyRest: () => apply(db, all.slice(at)) };
}

/** Creates a user the way Supabase Auth does (fires the on_auth_user_created trigger). */
export async function createUser(db: PGlite, id: string, email: string): Promise<void> {
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
}

/**
 * Runs `fn` as a signed-in user, with RLS enforced: role `authenticated` and the JWT `sub` claim
 * set for the transaction only. The transaction is rolled back so tests stay independent.
 */
export async function asUser<T>(db: PGlite, userId: string, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return runAs(db, "authenticated", userId, fn);
}

export async function asAnon<T>(db: PGlite, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return runAs(db, "anon", null, fn);
}

async function runAs<T>(
  db: PGlite,
  role: "authenticated" | "anon",
  userId: string | null,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  let result!: T;
  await db
    .transaction(async (tx) => {
      await tx.exec(`set local role ${role}`);
      if (userId) await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
      result = await fn(tx);
      throw ROLLBACK;
    })
    .catch((err) => {
      if (err !== ROLLBACK) throw err;
    });
  return result;
}

const ROLLBACK = Symbol("rollback");
