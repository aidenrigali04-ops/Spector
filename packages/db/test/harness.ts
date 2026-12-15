import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import type { Sql, TransactionSql } from "postgres";
import { databaseTarget, sameDatabase, type DatabaseTarget } from "../src/connection-url";
import { hostedSql, spectorDbOverSql } from "../src/hosted";
import { applyMigrations, supabaseShimPath } from "../src/migrate";
import { spectorDbOver } from "../src/local";
import { seedLocalFirm } from "../src/seed";
import type { SpectorDb } from "../src/types";

export const MIGRATIONS_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));

/**
 * Where the suite runs. Unset: a fresh in-memory PGlite per test file, as always. `SPECTOR_TEST_DATABASE_URL`: a
 * real Postgres (CI: the Supabase image after `supabase db start`), with every file's data reset when it opens its
 * database and the `SpectorDb` under test being the hosted one (`openHostedDb`'s). Run the files one at a time
 * there (`pnpm --filter @spector/db test:postgres`): they share the one database.
 */
const REAL_URL = process.env.SPECTOR_TEST_DATABASE_URL?.trim() || null;
export const ON_REAL_POSTGRES = REAL_URL !== null;

/**
 * The suite empties every table of the database it is given, so it refuses one that could be real. The host is the
 * one postgres.js will connect to (`databaseTarget` refuses `?host=`/`?port=` and the like): a database on this
 * machine, or one the caller marks throwaway with `SPECTOR_TEST_DATABASE_DESTRUCTIVE=yes` (CI does). Never the
 * app's own database (`SPECTOR_DATABASE_URL`: the same host, port and name, or the same Supabase project), opt-in
 * or not.
 */
export function assertDisposableTestDatabase(url: string, env: NodeJS.ProcessEnv = process.env): void {
  let target: DatabaseTarget;
  try {
    target = databaseTarget(url);
  } catch (err) {
    throw new Error(`SPECTOR_TEST_DATABASE_URL refused: ${(err as Error).message}`);
  }
  const app = env.SPECTOR_DATABASE_URL?.trim();
  if (app) {
    let same: boolean;
    try {
      same = sameDatabase(target, databaseTarget(app));
    } catch {
      same = app === url.trim();
    }
    if (same) throw new Error("SPECTOR_TEST_DATABASE_URL is the app's database. The tests empty it; refusing.");
  }
  if (!target.local && env.SPECTOR_TEST_DATABASE_DESTRUCTIVE !== "yes") {
    throw new Error(
      "SPECTOR_TEST_DATABASE_URL is not on this machine. The tests empty it; set SPECTOR_TEST_DATABASE_DESTRUCTIVE=yes only for a throwaway database.",
    );
  }
}

/** A transaction, or the database outside one: what the tests call on both backends. */
export interface TestTx {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[]; affectedRows?: number }>;
  exec(sql: string): Promise<unknown>;
}

/** The test database: PGlite, or a real Postgres on one connection (so it behaves as PGlite's one connection does). */
export interface TestPg extends TestTx {
  transaction<T>(fn: (tx: TestTx) => Promise<T>): Promise<T>;
}

const REAL = Symbol("real-postgres");
type RealPg = TestPg & { [REAL]: Sql };

const WRITES = new Set(["INSERT", "UPDATE", "DELETE", "MERGE"]);

function txOf(sql: Sql | TransactionSql): TestTx {
  return {
    async query<T>(text: string, params: unknown[] = []) {
      const r = await sql.unsafe(text, params as never[]);
      return { rows: Array.from(r) as T[], affectedRows: WRITES.has(r.command) ? r.count : 0 };
    },
    async exec(text: string) {
      await sql.unsafe(text);
    },
  };
}

function realPg(sql: Sql): RealPg {
  return {
    ...txOf(sql),
    transaction: <T>(fn: (tx: TestTx) => Promise<T>) => sql.begin((tx) => fn(txOf(tx))) as Promise<T>,
    [REAL]: sql,
  };
}

let schemaReady: Promise<void> | undefined;

/**
 * The real database's schema, once per process. On the Supabase stack the CLI has applied `supabase/migrations`
 * (recorded in `supabase_migrations.schema_migrations`): every file there must be applied, or the run stops. On a
 * bare Postgres the Supabase shim and the migrations are applied here, as on PGlite.
 */
async function prepareSchema(pg: RealPg): Promise<void> {
  const cli = await pg.query<{ ok: boolean }>("select to_regclass('supabase_migrations.schema_migrations') is not null as ok");
  if (cli.rows[0]?.ok) {
    const applied = new Set(
      (await pg.query<{ version: string }>("select version from supabase_migrations.schema_migrations")).rows.map((r) => r.version),
    );
    const missing = readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .filter((f) => !applied.has(f.split("_")[0]!));
    if (missing.length > 0) throw new Error(`Migrations not applied to the test database: ${missing.join(", ")}`);
    return;
  }
  // The same code that migrates PGlite, over the real connection (it uses only query, exec and transaction).
  await applyMigrations(pg as unknown as PGlite, MIGRATIONS_DIR);
}

/**
 * Empties every table the migrations made (schemas public and private) and every user, so each test file starts as
 * a fresh database would. The append-only tables refuse TRUNCATE by trigger; the reset turns those triggers off for
 * its own transaction only.
 */
const RESET_SQL = `do $$
declare
  t record;
  names text;
begin
  select string_agg(format('%I.%I', schemaname, tablename), ', ') into names
    from pg_tables where schemaname in ('public', 'private');
  if names is null then return; end if;
  for t in select schemaname, tablename from pg_tables where schemaname in ('public', 'private') loop
    execute format('alter table %I.%I disable trigger user', t.schemaname, t.tablename);
  end loop;
  execute 'truncate ' || names || ' restart identity cascade';
  for t in select schemaname, tablename from pg_tables where schemaname in ('public', 'private') loop
    execute format('alter table %I.%I enable trigger user', t.schemaname, t.tablename);
  end loop;
  delete from auth.users;
end $$`;

/** A fresh database with the Supabase shim (or the real Supabase schema) and every migration applied, in order. */
export async function createTestDb(): Promise<TestPg> {
  if (REAL_URL) {
    assertDisposableTestDatabase(REAL_URL);
    const pg = realPg(hostedSql(REAL_URL, { max: 1 }));
    schemaReady ??= prepareSchema(pg);
    await schemaReady;
    await pg.transaction((tx) => tx.exec(RESET_SQL));
    return pg;
  }
  const db = await PGlite.create({ extensions: { vector } });
  await applyMigrations(db, MIGRATIONS_DIR);
  return db;
}

/**
 * A database as it stood before the migration `file`, and a way to apply that one and the rest: to test a backfill
 * on rows written the old way. PGlite only (a real Postgres has every migration applied by the CLI).
 */
export async function createTestDbBefore(file: string): Promise<{ db: TestPg & { close(): Promise<void> }; applyRest: () => Promise<void> }> {
  const all = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const at = all.indexOf(file);
  if (at < 0) throw new Error(`No migration named ${file}`);
  const db = await PGlite.create({ extensions: { vector } });
  await db.exec(readFileSync(supabaseShimPath(), "utf8"));
  const apply = async (files: string[]) => {
    for (const f of files) {
      try {
        await db.exec(readFileSync(join(MIGRATIONS_DIR, f), "utf8"));
      } catch (err) {
        throw new Error(`Migration ${f} failed: ${(err as Error).message}`, { cause: err });
      }
    }
  };
  await apply(all.slice(0, at));
  return { db, applyRest: () => apply(all.slice(at)) };
}

/** `SpectorDb` over a test database: the local one over PGlite, the hosted one over real Postgres. Don't close it. */
export function testSpectorDb(db: TestPg): SpectorDb {
  const sql = (db as Partial<RealPg>)[REAL];
  return sql ? spectorDbOverSql(sql) : spectorDbOver(db as PGlite);
}

/**
 * Spector's six agreement starters and ten starter clauses, as their migrations insert them: on a real Postgres every table is emptied
 * before a file runs, the starters with them, so a test that needs their bodies puts them back.
 */
export async function restoreAgreementStarters(db: TestPg): Promise<void> {
  const sql = readFileSync(join(MIGRATIONS_DIR, "20261224001000_agreements.sql"), "utf8");
  const at = sql.indexOf("insert into public.agreement_templates");
  const end = sql.indexOf("$body$, 'spector');", at);
  if (at < 0 || end < 0) throw new Error("The agreement starters' insert wasn't found in its migration");
  await db.exec(`${sql.slice(at, end)}$body$, 'spector') on conflict (id) do nothing;`);
  // And the starter clauses (slice 5).
  const clauses = readFileSync(join(MIGRATIONS_DIR, "20261224002300_agreement_templates_clauses.sql"), "utf8");
  const from = clauses.indexOf("insert into public.agreement_clauses");
  const to = clauses.lastIndexOf("'spector', null, null);");
  if (from < 0 || to < from) throw new Error("The starter clauses' insert wasn't found in its migration");
  await db.exec(`${clauses.slice(from, to)}'spector', null, null) on conflict (id) do nothing;`);
}

/** Seeds the fictional firm (`SEED`) into a test database. */
export async function seedTestFirm(db: TestPg): Promise<void> {
  await seedLocalFirm(testSpectorDb(db));
}

/** Creates a user the way Supabase Auth does (fires the on_auth_user_created trigger). */
export async function createUser(db: TestPg, id: string, email: string): Promise<void> {
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
}

/**
 * Runs `fn` as a signed-in user, with RLS enforced: role `authenticated` and the JWT `sub` claim
 * set for the transaction only. The transaction is rolled back so tests stay independent.
 */
export async function asUser<T>(db: TestPg, userId: string, fn: (tx: TestTx) => Promise<T>): Promise<T> {
  return runAs(db, "authenticated", userId, fn);
}

export async function asAnon<T>(db: TestPg, fn: (tx: TestTx) => Promise<T>): Promise<T> {
  return runAs(db, "anon", null, fn);
}

async function runAs<T>(
  db: TestPg,
  role: "authenticated" | "anon",
  userId: string | null,
  fn: (tx: TestTx) => Promise<T>,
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
