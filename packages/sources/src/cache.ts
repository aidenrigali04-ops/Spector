/** A cached value and when it expires (epoch milliseconds; null never expires). */
export interface CacheEntry<T> {
  value: T;
  expiresAt: number | null;
}

export interface SourceCache {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;
  /** Like `get`, with the entry's expiry. Optional: a layered cache uses it to back-fill with the remaining life. */
  getEntry?<T>(key: string): Promise<CacheEntry<T> | undefined>;
}

export interface MemoryCacheOptions {
  now?: () => number;
  /** Most entries kept; the least recently used is dropped first. Unbounded when absent. */
  maxEntries?: number;
  /**
   * Approximate most bytes kept, measured once per `set` as the value's JSON length; the least recently used
   * go first, and a value larger than the whole budget is not stored. Unbounded when absent.
   */
  maxBytes?: number;
}

/** In-process cache. Fine for one run or a test, or (bounded) as the front of a `LayeredCache`. */
export class MemoryCache implements SourceCache {
  private readonly entries = new Map<string, CacheEntry<unknown>>();
  private readonly now: () => number;
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly sizes = new Map<string, number>();
  private bytes = 0;

  constructor(options: (() => number) | MemoryCacheOptions = {}) {
    const opts = typeof options === "function" ? { now: options } : options;
    this.now = opts.now ?? Date.now;
    this.maxEntries = opts.maxEntries ?? Infinity;
    this.maxBytes = opts.maxBytes ?? Infinity;
  }

  private remove(key: string): void {
    this.entries.delete(key);
    this.bytes -= this.sizes.get(key) ?? 0;
    this.sizes.delete(key);
  }

  /** The value's JSON length, or Infinity if it cannot be measured; 0 when there is no byte bound. */
  private sizeOf(value: unknown): number {
    if (this.maxBytes === Infinity) return 0;
    try {
      return JSON.stringify(value)?.length ?? 0;
    } catch {
      return Infinity;
    }
  }

  async getEntry<T>(key: string): Promise<CacheEntry<T> | undefined> {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== null && entry.expiresAt <= this.now()) {
      this.remove(key);
      return undefined;
    }
    // Map order is insertion order: re-inserting marks the entry most recently used.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return { ...entry } as CacheEntry<T>;
  }

  async get<T>(key: string): Promise<T | undefined> {
    return (await this.getEntry<T>(key))?.value;
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    this.remove(key);
    const size = this.sizeOf(value);
    if (size > this.maxBytes) return;
    this.entries.set(key, {
      value,
      expiresAt: ttlSeconds === undefined ? null : this.now() + ttlSeconds * 1000,
    });
    this.sizes.set(key, size);
    this.bytes += size;
    while (this.entries.size > this.maxEntries || this.bytes > this.maxBytes) {
      this.remove(this.entries.keys().next().value as string);
    }
  }
}

/**
 * A fast cache in front of a slower, longer-lived one. A miss in front is read from the back and copied to
 * the front for the entry's remaining life; a back cache without `getEntry` is read but never copied, since
 * its expiry is unknown. Writes go to both.
 */
export class LayeredCache implements SourceCache {
  constructor(
    private readonly front: SourceCache,
    private readonly back: SourceCache,
    private readonly now: () => number = Date.now,
  ) {}

  async getEntry<T>(key: string): Promise<CacheEntry<T> | undefined> {
    const hit = await entryOf<T>(this.front, key);
    if (hit) return hit.entry;
    const fromBack = await entryOf<T>(this.back, key);
    if (!fromBack) return undefined;
    if (fromBack.known) {
      const { value, expiresAt } = fromBack.entry;
      if (expiresAt === null) await this.front.set(key, value);
      else {
        const remaining = (expiresAt - this.now()) / 1000;
        if (remaining > 0) await this.front.set(key, value, remaining);
      }
    }
    return fromBack.entry;
  }

  async get<T>(key: string): Promise<T | undefined> {
    return (await this.getEntry<T>(key))?.value;
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    await Promise.all([this.front.set(key, value, ttlSeconds), this.back.set(key, value, ttlSeconds)]);
  }
}

async function entryOf<T>(
  cache: SourceCache,
  key: string,
): Promise<{ entry: CacheEntry<T>; known: boolean } | undefined> {
  if (cache.getEntry) {
    const entry = await cache.getEntry<T>(key);
    return entry ? { entry, known: true } : undefined;
  }
  const value = await cache.get<T>(key);
  return value === undefined ? undefined : { entry: { value, expiresAt: null }, known: false };
}
