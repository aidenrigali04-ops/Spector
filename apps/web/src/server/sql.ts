import "server-only";
import type { Queryable } from "@spector/db";
import { unstable_rethrow } from "next/navigation";
import { firmDbFromEnv } from "@/lib/db";
import { getViewer, type Viewer } from "./viewer";

/*
 * The shell's screens read the firm database through the app's one connection (SPECTOR_DATABASE_URL, or the local
 * database in development), as the signed-in member: row-level security and the matter walls decide what they see.
 */

/**
 * The rows of `sql` as JSON values, the way the screens expect them: timestamps as ISO strings, nested objects
 * (json_build_object) as objects, numerics as numbers. Also what an update or insert ... returning returns.
 */
export async function rows<T>(q: Queryable, sql: string, params: unknown[] = []): Promise<T[]> {
  // A CTE, not a subquery: Postgres takes an update or insert ... returning there, never in FROM.
  const r = await q.query<{ j: T }>(`with r as (${sql}) select to_json(r) as j from r`, params);
  return r.rows.map((x) => x.j);
}

/** The first row of `sql`, or null. */
export async function row<T>(q: Queryable, sql: string, params: unknown[] = []): Promise<T | null> {
  return (await rows<T>(q, sql, params))[0] ?? null;
}

/** The value a function call returns, as JSON. */
export async function call<T>(q: Queryable, sql: string, params: unknown[] = []): Promise<T> {
  const r = await q.query<{ j: T }>(`select to_json(${sql}) as j`, params);
  return r.rows[0]!.j;
}

async function firmDb() {
  const db = await firmDbFromEnv();
  if (!db) throw new Error("There is no firm database (set SPECTOR_DATABASE_URL).");
  return db;
}

/** Runs `fn` as the signed-in member, in one transaction, with row-level security. */
export async function asViewer<T>(fn: (q: Queryable, viewer: Viewer) => Promise<T>): Promise<T> {
  const viewer = await getViewer();
  const db = await firmDb();
  return db.asMember(viewer.id, (q) => fn(q, viewer));
}

/** Runs `fn` as the server, which reads every firm: only to find work to do, which then runs as the member it's for. */
export async function asServer<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
  return (await firmDb()).asServer(fn);
}

/** A database error's Postgres code (23505, 42501…), when it has one. */
export function pgCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

/** A database error's detail line, when Postgres gives one: what a refusal names as its reason. */
export function pgDetail(err: unknown): string | undefined {
  const detail = (err as { detail?: unknown } | null)?.detail;
  return typeof detail === "string" ? detail : undefined;
}

/** A database error's hint, when Spector's own functions give one: which of their refusals it is. */
export function pgHint(err: unknown): string | undefined {
  const hint = (err as { hint?: unknown } | null)?.hint;
  return typeof hint === "string" ? hint : undefined;
}

/** A database refusal, as the actions read it. */
export interface DbError {
  code?: string;
  message: string;
  /** Postgres's detail line and the constraint it names, when it gives them. */
  detail?: string;
  constraint?: string;
  /** Which of Spector's own refusals it is, when its functions say. */
  hint?: string;
}

/** Runs `fn` as the signed-in member; a database error comes back as a value instead of throwing. */
export async function tryAsViewer<T>(
  fn: (q: Queryable, viewer: Viewer) => Promise<T>,
): Promise<{ data: T; error: null } | { data: null; error: DbError }> {
  return attempt(() => asViewer(fn));
}

/**
 * Like `tryAsViewer`, for a caller that already holds the signed-in member (a route handler that checked
 * who is signed in): it skips the second read of the session and the viewer's own queries.
 */
export async function tryAsMember<T>(
  userId: string,
  fn: (q: Queryable) => Promise<T>,
): Promise<{ data: T; error: null } | { data: null; error: DbError }> {
  return attempt(async () => (await firmDb()).asMember(userId, fn));
}

async function attempt<T>(
  run: () => Promise<T>,
): Promise<{ data: T; error: null } | { data: null; error: DbError }> {
  try {
    return { data: await run(), error: null };
  } catch (err) {
    unstable_rethrow(err);
    const e = (err ?? {}) as { detail?: unknown; constraint_name?: unknown; constraint?: unknown };
    const text = (v: unknown) => (typeof v === "string" ? v : undefined);
    return {
      data: null,
      error: {
        code: pgCode(err),
        message: err instanceof Error ? err.message : String(err),
        detail: text(e.detail),
        constraint: text(e.constraint_name) ?? text(e.constraint),
        hint: pgHint(err),
      },
    };
  }
}
