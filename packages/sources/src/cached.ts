import type { SourceCache } from "./cache";
import type { SourceDeps } from "./http";
import { ok, type SourceResult } from "./result";

/** Loads in flight, per cache and key, so concurrent look-ups of one key share one request. */
const inFlight = new WeakMap<SourceCache, Map<string, Promise<SourceResult<unknown>>>>();

/**
 * One cached look-up: a hit is `ok(value)`; a miss runs `load` and stores only an `ok` result, so a failure
 * is asked again next time. Concurrent calls for the same key on the same cache share one load, forgotten
 * once it settles. `ttlSeconds` may depend on the value. A cache error is a miss (read) or a no-op (write).
 */
export function cached<T>(
  deps: SourceDeps,
  key: string,
  ttlSeconds: number | ((value: T) => number),
  load: () => Promise<SourceResult<T>>,
): Promise<SourceResult<T>> {
  const cache = deps.cache;
  let pending = inFlight.get(cache);
  if (!pending) {
    pending = new Map();
    inFlight.set(cache, pending);
  }
  const shared = pending.get(key);
  if (shared) return shared as Promise<SourceResult<T>>;

  const byKey = pending;
  const run = (async (): Promise<SourceResult<T>> => {
    const hit = await Promise.resolve()
      .then(() => cache.get<T>(key))
      .catch(() => undefined);
    if (hit !== undefined) return ok(hit);
    const res = await load();
    if (res.ok) {
      const ttl = typeof ttlSeconds === "function" ? ttlSeconds(res.value) : ttlSeconds;
      await Promise.resolve()
        .then(() => cache.set(key, res.value, ttl))
        .catch(() => undefined);
    }
    return res;
  })().finally(() => byKey.delete(key));
  byKey.set(key, run);
  return run;
}
