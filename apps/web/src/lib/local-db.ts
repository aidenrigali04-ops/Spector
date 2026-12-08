import "server-only";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { openLocalDb, seedLocalFirm, type SpectorDb } from "@spector/db";
import { isProductionDeployment } from "./checks-server";
import { hostedDbAsked } from "./env";

type Env = Record<string, string | undefined>;

/**
 * The local firm database is for the development server on this computer only: refused by any production
 * server (`next start` anywhere, so a Host header can never open it), in a production deployment and anywhere
 * on Vercel (preview included). It is also off whenever the hosted database is asked for (SPECTOR_DATABASE_URL):
 * a process has one firm database, never two. The app's firm database is `firmDbFromEnv` (lib/db.ts).
 */
export function localDbOn(env: Env): boolean {
  return env.NODE_ENV !== "production" && !isProductionDeployment(env) && !env.VERCEL && !hostedDbAsked(env);
}

/** Where local run data lives: `SPECTOR_DATA_DIR`, else `<cwd>/.spector-data` (ignored by git). */
export function localDataDir(env: Env, cwd: string = process.cwd()): string {
  return env.SPECTOR_DATA_DIR?.trim() || join(cwd, ".spector-data");
}

/** `supabase/migrations`, found by walking up from `cwd` (apps/web in dev, the repo root in tests). */
function migrationsDir(cwd: string): string {
  for (let dir = cwd; ; dir = dirname(dir)) {
    const candidate = join(dir, "supabase", "migrations");
    if (existsSync(candidate)) return candidate;
    if (dirname(dir) === dir) throw new Error(`supabase/migrations not found above ${cwd}`);
  }
}

const CACHE = Symbol.for("spector.localDb");
type Cache = { [CACHE]?: Promise<SpectorDb> };

/**
 * The local database at `<data dir>/db`, migrated and seeded on first open, or null when it is off. One
 * instance per process, kept on `globalThis` so hot reload reuses it. A failed open is not cached.
 */
export function localDbFromEnv(env: Env, cwd: string = process.cwd()): Promise<SpectorDb | null> {
  if (!localDbOn(env)) return Promise.resolve(null);
  const cache = globalThis as Cache;
  cache[CACHE] ??= (async () => {
    const db = await openLocalDb(join(localDataDir(env, cwd), "db"), migrationsDir(cwd));
    try {
      await seedLocalFirm(db);
    } catch (err) {
      await db.close();
      throw err;
    }
    return db;
  })().catch((err: unknown) => {
    delete cache[CACHE];
    throw err;
  });
  return cache[CACHE];
}
