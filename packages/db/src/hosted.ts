import postgres, { type Sql, type TransactionSql } from "postgres";
import { databaseTarget, type DatabaseTarget } from "./connection-url";
import type { Queryable, SpectorDb } from "./types";

/**
 * The hosted firm database (Supabase Postgres) as a `SpectorDb`, over postgres.js. The same contract as the local
 * database (`spectorDbOver` in local.ts): every call is one transaction; `asMember` runs with row-level security as
 * the signed-in person; `asServer` runs as the connecting role. Errors are the server's own (`.code` is the
 * SQLSTATE), so a walled row and a missing one fail exactly as they do locally.
 */

/**
 * int8 read as a number, as PGlite reads it (a count, a sequence value). postgres.js would give a string.
 * Values past 2^53 lose precision here exactly as they do locally.
 */
const INT8_AS_NUMBER = {
  to: 20,
  from: [20],
  serialize: (x: unknown) => String(x),
  parse: (x: string) => Number(x),
};

/**
 * json and jsonb written as PGlite writes them: a string is sent as it is (it is already JSON), anything else is
 * stringified. postgres.js would stringify a string again, storing a JSON string instead of the object it holds.
 */
const JSON_AS_PGLITE = {
  to: 114,
  from: [114, 3802],
  serialize: (x: unknown) => (typeof x === "string" ? x : JSON.stringify(x)),
  parse: (x: string) => JSON.parse(x) as unknown,
};

export interface HostedDbOptions {
  /** Connections this process may hold. Small: each serverless instance has its own pool. Default 3. */
  max?: number;
  /** Seconds an idle connection is kept. Default 20, so a frozen instance does not hold the pooler's slots. */
  idleTimeoutSeconds?: number;
  /** Seconds to wait for a connection to open. Default 10. */
  connectTimeoutSeconds?: number;
  /**
   * Seconds a connection lives before it is replaced; null for never. Default 30 minutes. A loader that holds a
   * session's lock, settings or temporary table for hours passes null: a replaced connection has none of them.
   */
  maxLifetimeSeconds?: number | null;
}

/**
 * TLS for the pool, decided about the host postgres.js will really connect to (`databaseTarget`, which refuses a
 * URL that moves it with `?host=`/`?port=`). A non-blank `sslmode`/`sslrootcert` in the URL wins (e.g.
 * `sslmode=verify-full&sslrootcert=<CA file>` verifies the server; a mode that allows plaintext to a host off this
 * computer is refused). Without them: TLS without verification for every host but this computer (the CI and local
 * Supabase stacks listen on 127.0.0.1 without TLS).
 */
function sslFor(url: string): false | "require" | undefined {
  let target: DatabaseTarget;
  try {
    target = databaseTarget(url);
  } catch (err) {
    throw new Error(`${(err as Error).message} Check SPECTOR_DATABASE_URL.`);
  }
  if (target.sslmode !== null || target.sslrootcert) return undefined;
  return target.local ? false : "require";
}

/**
 * The connection pool for `url`. Made for Supabase's transaction pooler (port 6543): no prepared statements
 * (`prepare: false`; a pooled session lasts one transaction), a small pool and a short idle timeout. Anything a
 * call sets (role, claims) is `set local`/`set_config(..., true)` inside its own transaction, so nothing outlives it.
 */
export function hostedSql(url: string, opts: HostedDbOptions = {}): Sql {
  const ssl = sslFor(url);
  return postgres(url, {
    prepare: false,
    max: opts.max ?? 3,
    idle_timeout: opts.idleTimeoutSeconds ?? 20,
    connect_timeout: opts.connectTimeoutSeconds ?? 10,
    max_lifetime: opts.maxLifetimeSeconds === undefined ? 60 * 30 : opts.maxLifetimeSeconds,
    ...(ssl === undefined ? {} : { ssl }),
    types: { int8: INT8_AS_NUMBER, json: JSON_AS_PGLITE },
    onnotice: () => undefined,
  });
}

const WRITES = new Set(["INSERT", "UPDATE", "DELETE", "MERGE"]);

function queryable(tx: TransactionSql): Queryable {
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      const r = await tx.unsafe(sql, params as postgres.ParameterOrJSON<never>[]);
      // PGlite counts only rows written; a select reports 0.
      return { rows: Array.from(r) as T[], affectedRows: WRITES.has(r.command) ? r.count : 0 };
    },
  };
}

/**
 * The role and the claims `auth.uid()` and `auth.role()` read, as PostgREST sets them for a signed-in request, in
 * one statement: `set_config('role', ..., true)` is `set local role`, without a round trip of its own.
 */
const MEMBER_SETTINGS = `select set_config('role', 'authenticated', true),
       set_config('request.jwt.claims', $2, true),
       set_config('request.jwt.claim.sub', $1, true),
       set_config('request.jwt.claim.role', 'authenticated', true)`;

/** `SpectorDb` over a postgres.js pool. Closing it ends the pool. */
export function spectorDbOverSql(sql: Sql): SpectorDb {
  return {
    asMember<T>(userId: string, fn: (q: Queryable) => Promise<T>): Promise<T> {
      return sql.begin(async (tx) => {
        await tx.unsafe(MEMBER_SETTINGS, [userId, JSON.stringify({ sub: userId, role: "authenticated" })]);
        return fn(queryable(tx));
      }) as Promise<T>;
    },
    asServer<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
      return sql.begin((tx) => fn(queryable(tx))) as Promise<T>;
    },
    close: () => sql.end({ timeout: 5 }),
  };
}

/** Opens the hosted firm database at `url` (no network until the first call). Migrations are applied by the Supabase CLI, never here. */
export function openHostedDb(url: string, opts: HostedDbOptions = {}): SpectorDb {
  return spectorDbOverSql(hostedSql(url, opts));
}
