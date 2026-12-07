import { createHash } from "node:crypto";
import type { Queryable } from "../types";

/**
 * The case-law look-up cache in Postgres (`source_cache`; migration 20261207300000), shared by every server
 * instance. It implements `@spector/sources`' `SourceCache` from outside (this package does not depend on
 * sources). Values are public case law and search results only, never firm data or a user's text.
 *
 * Keyed by the SHA-256 of the cache schema and the key (pass sources' `SOURCE_CACHE_SCHEMA`, so a changed value
 * shape is never read back). Writes are upserts with an expiry; an expired row is a miss and `prune` deletes
 * it. A value whose JSON is over `maxValueBytes` is not stored. Like the disk cache it never fails a look-up:
 * any error is a miss or a no-op.
 */

/** The largest value stored, as JSON bytes (the table's check allows no more). */
export const SOURCE_CACHE_MAX_VALUE_BYTES = 8 * 1024 * 1024;

export interface SourceCacheEntry<T> {
  value: T;
  expiresAt: number | null;
}

export class PostgresSourceCache {
  readonly #q: Queryable;
  readonly #schema: string;
  readonly #now: () => number;
  readonly #maxValueBytes: number;

  constructor(q: Queryable, opts: { schema: string; now?: () => number; maxValueBytes?: number }) {
    this.#q = q;
    this.#schema = opts.schema;
    this.#now = opts.now ?? Date.now;
    this.#maxValueBytes = Math.min(opts.maxValueBytes ?? SOURCE_CACHE_MAX_VALUE_BYTES, SOURCE_CACHE_MAX_VALUE_BYTES);
  }

  #hash(key: string): string {
    return createHash("sha256").update(`${this.#schema}\n${key}`).digest("hex");
  }

  async getEntry<T>(key: string): Promise<SourceCacheEntry<T> | undefined> {
    try {
      const { rows } = await this.#q.query<{ value: string; expires_at_ms: number | string | null }>(
        "select value, expires_at_ms from public.source_cache where key_hash = $1 and (expires_at_ms is null or expires_at_ms > $2::bigint)",
        [this.#hash(key), Math.floor(this.#now())],
      );
      const row = rows[0];
      if (!row) return undefined;
      return { value: JSON.parse(row.value) as T, expiresAt: row.expires_at_ms === null ? null : Number(row.expires_at_ms) };
    } catch {
      return undefined;
    }
  }

  async get<T>(key: string): Promise<T | undefined> {
    return (await this.getEntry<T>(key))?.value;
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    const hash = this.#hash(key);
    let json: string | undefined;
    try {
      json = JSON.stringify(value);
    } catch {
      json = undefined;
    }
    try {
      if (json === undefined || Buffer.byteLength(json) > this.#maxValueBytes) {
        // Not storable: the older value under this key must not be read in its place.
        await this.#q.query("delete from public.source_cache where key_hash = $1", [hash]);
        return;
      }
      const expiresAt = ttlSeconds === undefined ? null : Math.round(this.#now() + ttlSeconds * 1000);
      await this.#q.query(
        `insert into public.source_cache (key_hash, value, expires_at_ms) values ($1, $2, $3::bigint)
         on conflict (key_hash) do update set value = excluded.value, expires_at_ms = excluded.expires_at_ms, stored_at = now()`,
        [hash, json, expiresAt],
      );
    } catch {
      // A cache write that fails is only a miss later.
    }
  }

  /** Deletes expired rows; returns how many. */
  async prune(): Promise<number> {
    try {
      const { rows } = await this.#q.query<{ n: number }>(
        "with d as (delete from public.source_cache where expires_at_ms is not null and expires_at_ms <= $1::bigint returning 1) select count(*)::int as n from d",
        [Math.floor(this.#now())],
      );
      return rows[0]?.n ?? 0;
    } catch {
      return 0;
    }
  }
}
