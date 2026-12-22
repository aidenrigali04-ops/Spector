import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, freshMigratedDb, ON_REAL_POSTGRES, type TestPg } from "./harness";

/**
 * Every other file's database is loaded from the saved copy of the migrated database (harness.ts). This one checks
 * that copy is the database a fresh migration makes: the same columns, functions and grants, policies, triggers,
 * extensions, the rows the migrations insert, and the record of which migrations ran.
 */
const FINGERPRINT = `select
  (select string_agg(format('%s.%s.%s %s %s %s', table_schema, table_name, column_name, data_type, is_nullable,
      coalesce(column_default, '')), E'\\n' order by table_schema, table_name, ordinal_position)
     from information_schema.columns where table_schema not in ('pg_catalog', 'information_schema')) as columns,
  (select string_agg(format('%s.%s(%s) %s %s %s', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid),
      md5(p.prosrc), p.prosecdef, coalesce(array_to_string(p.proacl, ','), '')), E'\\n'
      order by n.nspname, p.proname, pg_get_function_identity_arguments(p.oid))
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname not in ('pg_catalog', 'information_schema')) as functions,
  (select string_agg(format('%s.%s %s %s %s %s', schemaname, tablename, policyname, cmd, coalesce(qual, ''),
      coalesce(with_check, '')), E'\\n' order by schemaname, tablename, policyname) from pg_policies) as policies,
  (select string_agg(format('%s %s', tgrelid::regclass, tgname), E'\\n' order by tgrelid::regclass::text, tgname)
     from pg_trigger where not tgisinternal) as triggers,
  (select string_agg(format('%s %s', extname, extversion), E'\\n' order by extname) from pg_extension) as extensions,
  (select string_agg(format('%s.%s %s', n.nspname, c.relname, c.relrowsecurity), E'\\n' order by n.nspname, c.relname)
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind = 'r' and n.nspname not in ('pg_catalog', 'information_schema')) as row_security,
  (select string_agg(name, E'\\n' order by name) from spector_local.migrations) as migrations`;

async function rowCounts(db: TestPg): Promise<Record<string, number>> {
  const tables = await db.query<{ name: string }>(
    "select format('%I.%I', schemaname, tablename) as name from pg_tables where schemaname in ('public', 'private', 'auth', 'storage') order by 1",
  );
  const counts: Record<string, number> = {};
  for (const { name } of tables.rows) {
    counts[name] = (await db.query<{ n: number }>(`select count(*)::int as n from ${name}`)).rows[0]!.n;
  }
  return counts;
}

describe.skipIf(ON_REAL_POSTGRES)("the saved copy of the migrated database", () => {
  let fresh: PGlite;
  let loaded: TestPg & { close?: () => Promise<void> };

  beforeAll(async () => {
    fresh = await freshMigratedDb();
    loaded = await createTestDb();
  }, 300_000); // the one fresh migration in the suite, on purpose
  afterAll(async () => {
    await fresh?.close();
    await loaded?.close?.();
  });

  it("has the schema, grants and migration record a fresh migration makes", async () => {
    const [a] = (await fresh.query(FINGERPRINT)).rows;
    const [b] = (await loaded.query(FINGERPRINT)).rows;
    expect(b).toEqual(a);
    expect((a as { migrations: string }).migrations.split("\n").length).toBeGreaterThan(100);
  });

  it("has the rows the migrations insert, and nothing else", async () => {
    expect(await rowCounts(loaded)).toEqual(await rowCounts(fresh));
  });

  it("is a database of its own: a write in one file's copy is not in the next", async () => {
    await loaded.exec("insert into auth.users (id) values ('00000000-0000-4000-8000-0000000000aa')");
    const next = (await createTestDb()) as TestPg & { close(): Promise<void> };
    const seen = await next.query<{ n: number }>(
      "select count(*)::int as n from auth.users where id = '00000000-0000-4000-8000-0000000000aa'",
    );
    expect(seen.rows[0]!.n).toBe(0);
    await next.close();
  });
});
