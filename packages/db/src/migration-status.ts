import type { Queryable } from "./types";

/**
 * Which of `expected` (migration versions, the digits before a file's first underscore) the database has not
 * applied, oldest first; null when it keeps no migration history to read. The hosted database's history is the
 * Supabase CLI's (`supabase_migrations.schema_migrations`, keyed by version); the local one's is
 * `spector_local.migrations` (`applyMigrations`, keyed by file name). Run it as the server: members can't read either.
 */
export async function pendingMigrations(q: Queryable, expected: readonly string[]): Promise<string[] | null> {
  const has = await q.query<{ cli: boolean; local: boolean }>(
    `select to_regclass('supabase_migrations.schema_migrations') is not null as cli,
            to_regclass('spector_local.migrations') is not null as local`,
  );
  const { cli, local } = has.rows[0] ?? { cli: false, local: false };
  if (!cli && !local) return null;
  const rows = await q.query<{ version: string }>(
    cli
      ? "select version from supabase_migrations.schema_migrations"
      : "select split_part(name, '_', 1) as version from spector_local.migrations",
  );
  const applied = new Set(rows.rows.map((r) => r.version));
  return [...new Set(expected)].filter((v) => !applied.has(v)).sort();
}
