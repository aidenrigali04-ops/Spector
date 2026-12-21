import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";

/*
 * The migrations a build was made with, so /api/health can say whether the database it runs on has them all. Merging
 * puts code live but not its migrations: someone pushes them after (docs/phases/handoff.md, "Going live"). On
 * 2026-12-21 two never were, and chat and firm settings broke with nothing saying why.
 */

/** `supabase/migrations`, found by walking up from `cwd` (apps/web in dev and on Vercel, the repo root in tests). */
export function findMigrationsDir(cwd: string): string {
  for (let dir = cwd; ; dir = dirname(dir)) {
    const candidate = join(dir, "supabase", "migrations");
    if (existsSync(candidate)) return candidate;
    if (dirname(dir) === dir) throw new Error(`supabase/migrations not found above ${cwd}`);
  }
}

/** The versions of the migrations in `dir` (the digits before each file's first underscore), oldest first. */
export function migrationVersions(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .map((f) => f.slice(0, f.indexOf("_")))
    .sort();
}

/** next.config bakes `migrationVersions` into the build as this, comma-separated. */
export const BUILD_MIGRATIONS_ENV = "SPECTOR_BUILD_MIGRATIONS";

/** The migration versions this build was made with, or null when it was made without them. */
export function builtMigrations(value: string | undefined = process.env.SPECTOR_BUILD_MIGRATIONS): string[] | null {
  const versions = (value ?? "").split(",").filter(Boolean);
  return versions.length > 0 ? versions : null;
}
