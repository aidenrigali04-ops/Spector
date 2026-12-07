import { describe, expect, it } from "vitest";
import { MemoryCache, type SourceCache } from "./cache";
import { cached } from "./cached";
import type { SourceDeps } from "./http";
import { fail, ok, type SourceResult } from "./result";

const depsWith = (cache: SourceCache = new MemoryCache()): SourceDeps => ({
  fetch: (async () => {
    throw new Error("no fetch in these tests");
  }) as typeof fetch,
  cache,
});

function counter<T>(result: () => SourceResult<T>) {
  let calls = 0;
  const load = async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 1));
    return result();
  };
  return { load, calls: () => calls };
}

describe("cached", () => {
  it("a miss loads and stores; a hit returns ok(value) without loading", async () => {
    const deps = depsWith();
    const c = counter(() => ok({ n: 1 }));
    expect(await cached(deps, "k", 60, c.load)).toEqual(ok({ n: 1 }));
    expect(await cached(deps, "k", 60, c.load)).toEqual(ok({ n: 1 }));
    expect(c.calls()).toBe(1);
  });

  it("stores with the given TTL", async () => {
    const cache = new MemoryCache({ now: () => 0 });
    await cached(depsWith(cache), "k", 60, async () => ok(1));
    expect(await cache.getEntry("k")).toEqual({ value: 1, expiresAt: 60_000 });
  });

  it("the TTL may depend on the value", async () => {
    const cache = new MemoryCache({ now: () => 0 });
    const ttl = (v: number[]) => (v.length === 0 ? 10 : 100);
    await cached(depsWith(cache), "empty", ttl, async () => ok<number[]>([]));
    await cached(depsWith(cache), "full", ttl, async () => ok([1]));
    expect((await cache.getEntry("empty"))?.expiresAt).toBe(10_000);
    expect((await cache.getEntry("full"))?.expiresAt).toBe(100_000);
  });

  it("a failure is never stored, so the next call loads again", async () => {
    const deps = depsWith();
    let next: SourceResult<number> = fail("unavailable", "HTTP 500");
    const c = counter(() => next);
    expect(await cached(deps, "k", 60, c.load)).toEqual(fail("unavailable", "HTTP 500"));
    next = ok(2);
    expect(await cached(deps, "k", 60, c.load)).toEqual(ok(2));
    expect(c.calls()).toBe(2);
  });

  it("two concurrent calls for one key on one cache make one load", async () => {
    const deps = depsWith();
    const c = counter(() => ok("v"));
    const [a, b] = await Promise.all([cached(deps, "k", 60, c.load), cached(deps, "k", 60, c.load)]);
    expect(a).toEqual(ok("v"));
    expect(b).toEqual(ok("v"));
    expect(c.calls()).toBe(1);
  });

  it("the shared load is cleared when it settles, failure included", async () => {
    const deps = depsWith();
    const c = counter<number>(() => fail("rate_limited", "HTTP 429", "2026-12-04T12:01:00.000Z"));
    await Promise.all([cached(deps, "k", 60, c.load), cached(deps, "k", 60, c.load)]);
    await cached(deps, "k", 60, c.load);
    expect(c.calls()).toBe(2);
  });

  it("different caches or different keys do not share a load", async () => {
    const c = counter(() => ok(1));
    const deps = depsWith();
    await Promise.all([
      cached(deps, "a", 60, c.load),
      cached(deps, "b", 60, c.load),
      cached(depsWith(), "a", 60, c.load),
    ]);
    expect(c.calls()).toBe(3);
  });

  it("a cache that throws is a miss on read and a no-op on write", async () => {
    const broken: SourceCache = {
      get: async () => {
        throw new Error("disk gone");
      },
      set: async () => {
        throw new Error("disk gone");
      },
    };
    expect(await cached(depsWith(broken), "k", 60, async () => ok(3))).toEqual(ok(3));
  });
});
