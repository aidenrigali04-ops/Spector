import type { Queryable } from "../types";

/** The sign-in steps Spector limits (`auth_attempt_counts`; migration 20261208100000). */
export type AuthAttemptStep = "password" | "code" | "send";

/** What one bucket allows: `max` attempts in each fixed window of `windowSeconds`. */
export interface AttemptLimit {
  max: number;
  windowSeconds: number;
}

/**
 * Counts an attempt and answers whether it is allowed. One statement: the window's row is created at 1, or raised by
 * one only while it is under the limit, so interleaved attempts can never pass it. An attempt over the limit is not
 * counted (the window still ends on time).
 */
export const COUNT_ATTEMPT_SQL = `insert into public.auth_attempt_counts (bucket, window_start, attempts)
select $1, to_timestamp($2::bigint), 1 where $3::int > 0
on conflict (bucket, window_start) do update set attempts = auth_attempt_counts.attempts + 1
 where auth_attempt_counts.attempts < $3::int
returning attempts`;

/** Windows that ended more than a day ago. */
export const PRUNE_ATTEMPTS_SQL = `delete from public.auth_attempt_counts where window_start < now() - interval '1 day' - make_interval(secs => $1::int)`;

const BUCKET = /^(password|code|send):(ip|email):[0-9a-f]{64}$/;

/**
 * Spector's limits on sign-in attempts in Postgres. A bucket is `<step>:<ip|email>:<64 hex>` (the caller hashes the
 * address or email). A store that cannot be reached throws: the attempt is refused by the caller, never let through.
 */
export class PostgresAttemptLimiter {
  readonly #q: Queryable;
  readonly #prune: () => boolean;

  constructor(q: Queryable, opts: { prune?: () => boolean } = {}) {
    this.#q = q;
    // About one call in fifty also deletes old windows, so the table stays small without a scheduled job.
    this.#prune = opts.prune ?? (() => Math.random() < 0.02);
  }

  /** Counts an attempt in `bucket`; false when this window's limit is already reached. */
  async tryAttempt(bucket: string, limit: AttemptLimit, now: Date = new Date()): Promise<boolean> {
    if (!BUCKET.test(bucket)) throw new Error("Not a sign-in attempt bucket.");
    if (!Number.isInteger(limit.max) || limit.max < 0 || !Number.isInteger(limit.windowSeconds) || limit.windowSeconds < 1) {
      throw new Error("An attempt limit is a whole number of attempts in a whole number of seconds.");
    }
    const nowSec = Math.floor(now.getTime() / 1000);
    const windowStart = nowSec - (nowSec % limit.windowSeconds);
    const { rows } = await this.#q.query<{ attempts: number }>(COUNT_ATTEMPT_SQL, [bucket, windowStart, limit.max]);
    if (this.#prune()) await this.#q.query(PRUNE_ATTEMPTS_SQL, [limit.windowSeconds]).catch(() => undefined);
    return rows.length === 1;
  }
}
