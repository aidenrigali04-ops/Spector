import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PGlite } from "@electric-sql/pglite";

/** What Supabase provides before our migrations run (roles, `auth.users`, `auth.uid()`). Local and tests only. */
export function supabaseShimPath(): string {
  // Not bundled as an asset: read from the package's own folder at run time.
  return fileURLToPath(new URL(/* webpackIgnore: true */ "./supabase-shim.sql", import.meta.url));
}

/**
 * Migrations renamed after they merged, each new name to its old one. Their versions sorted before one the hosted
 * database already had, which hosted refuses (CLAUDE.md), or repeated another's, so they moved after main's newest with their contents
 * unchanged. A local database that applied a file under its old name already has it.
 */
const RENAMED: Readonly<Record<string, string>> = {
  "20261224001100_merge_records.sql": "20261223002400_merge_records.sql",
  "20261224001200_data_quality.sql": "20261223002500_data_quality.sql",
  // Merged with the same version as 20261224003600_meetings.sql, which hosted keys its migration table by.
  "20261224003601_matter_cover.sql": "20261224003600_matter_cover.sql",
  "20261224003710_release_requests.sql": "20261224003600_release_requests.sql",
};

/**
 * Brings a PGlite database up to date: the Supabase shim once (when schema `auth` is missing), then each
 * migration in `dir` not yet applied, in name order, each in its own transaction and recorded in
 * `spector_local.migrations`. Returns the names applied this time.
 */
export async function applyMigrations(db: PGlite, dir: string, shimPath?: string): Promise<string[]> {
  const hasAuth = await db.query<{ ok: boolean }>("select exists (select 1 from pg_namespace where nspname = 'auth') as ok");
  if (!hasAuth.rows[0]?.ok) await db.exec(readFileSync(shimPath ?? supabaseShimPath(), "utf8"));

  await db.exec(`
    create schema if not exists spector_local;
    create table if not exists spector_local.migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    );
    -- One-time local imports (F6: the old checks.db history), each done once by name.
    create table if not exists spector_local.imports (
      name text primary key,
      done_at timestamptz not null default now()
    );
  `);
  const done = new Set(
    (await db.query<{ name: string }>("select name from spector_local.migrations")).rows.map((r) => r.name),
  );

  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const before = RENAMED[file];
    if (before !== undefined && done.has(before)) {
      await db.query("insert into spector_local.migrations (name) values ($1)", [file]);
      continue;
    }
    const sql = readFileSync(join(dir, file), "utf8");
    try {
      await db.transaction(async (tx) => {
        await tx.exec(sql);
        await tx.query("insert into spector_local.migrations (name) values ($1)", [file]);
      });
    } catch (err) {
      throw new Error(`Migration ${file} failed: ${(err as Error).message}`, { cause: err });
    }
    applied.push(file);
  }
  return applied;
}
