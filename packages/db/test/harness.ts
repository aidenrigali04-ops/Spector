import { fileURLToPath } from "node:url";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { applyMigrations } from "../src/migrate";
import { spectorDbOver } from "../src/local";
import { seedLocalFirm } from "../src/seed";
import type { SpectorDb } from "../src/types";

export const MIGRATIONS_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));

/** A fresh in-memory Postgres with the Supabase shim and every migration applied, in order. */
export async function createTestDb(): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { vector } });
  await applyMigrations(db, MIGRATIONS_DIR);
  return db;
}

/** `SpectorDb` over a test database. Don't close it: the test owns the PGlite. */
export function testSpectorDb(db: PGlite): SpectorDb {
  return spectorDbOver(db);
}

/** Seeds the fictional firm (`SEED`) into a test database. */
export async function seedTestFirm(db: PGlite): Promise<void> {
  await seedLocalFirm(spectorDbOver(db));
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
