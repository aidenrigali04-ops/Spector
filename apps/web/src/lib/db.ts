import "server-only";
import { openHostedDb, type SpectorDb } from "@spector/db";
import { hostedDatabaseUrl, hostedDbAsked } from "./env";
import { localDbFromEnv, localDbOn } from "./local-db";

type Env = Record<string, string | undefined>;

/**
 * The app's one firm database. SPECTOR_DATABASE_URL set: the hosted database (Supabase Postgres), in any
 * environment. Unset: the local database, in development only (`localDbOn`); production and Vercel have none.
 */
export function firmDbOn(env: Env): boolean {
  return hostedDbAsked(env) || localDbOn(env);
}

const CACHE = Symbol.for("spector.hostedDb");
type Cache = { [CACHE]?: { url: string; db: SpectorDb } };

/** One pool per process (kept on `globalThis` so hot reload reuses it), opened again if the URL changes. */
function hostedDb(url: string): SpectorDb {
  const cache = globalThis as Cache;
  const held = cache[CACHE];
  if (held?.url === url) return held.db;
  if (held) void held.db.close().catch(() => undefined);
  // A page starts around ten reads at once, each its own transaction; the package's default of three made them
  // queue. The transaction pooler shares its server connections, so ten here is still few.
  const db = openHostedDb(url, { max: 10 });
  cache[CACHE] = { url, db };
  return db;
}

/**
 * The firm database, or null when there is none. A SPECTOR_DATABASE_URL that is not a usable postgres URL rejects: the
 * caller fails closed, and the local database is never used in its place.
 */
export async function firmDbFromEnv(env: Env = process.env, cwd: string = process.cwd()): Promise<SpectorDb | null> {
  const url = hostedDatabaseUrl(env);
  if (url) return hostedDb(url);
  return localDbFromEnv(env, cwd);
}
