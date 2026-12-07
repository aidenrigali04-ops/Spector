import { describe, expect, it } from "vitest";
import { LayeredCache, MemoryCache } from "./cache";

describe("MemoryCache", () => {
  it("is unbounded by default", async () => {
    const cache = new MemoryCache();
    for (let i = 0; i < 5000; i++) await cache.set(`k${i}`, i);
    expect(await cache.get("k0")).toBe(0);
    expect(await cache.get("k4999")).toBe(4999);
  });

  it("still takes a clock as its only argument", async () => {
    let t = 1_000;
    const cache = new MemoryCache(() => t);
    await cache.set("a", 1, 10);
    t += 10_000;
    expect(await cache.get("a")).toBeUndefined();
  });

  it("with maxEntries drops the least recently used entry first", async () => {
    const cache = new MemoryCache({ maxEntries: 2 });
    await cache.set("a", 1);
    await cache.set("b", 2);
    expect(await cache.get("a")).toBe(1); // a is now the most recently used
    await cache.set("c", 3);
    expect(await cache.get("b")).toBeUndefined();
    expect(await cache.get("a")).toBe(1);
    expect(await cache.get("c")).toBe(3);
  });

  it("overwriting a key does not count twice", async () => {
    const cache = new MemoryCache({ maxEntries: 2 });
    await cache.set("a", 1);
    await cache.set("a", 2);
    await cache.set("b", 3);
    expect(await cache.get("a")).toBe(2);
    expect(await cache.get("b")).toBe(3);
  });

  it("with maxBytes drops the least recently used entries until the JSON size fits", async () => {
    const cache = new MemoryCache({ maxBytes: 30 });
    const ten = "x".repeat(8); // JSON.stringify gives 10 characters
    await cache.set("a", ten);
    await cache.set("b", ten);
    await cache.set("c", ten);
    expect(await cache.get("a")).toBe(ten); // a is now the most recently used
    await cache.set("d", ten);
    expect(await cache.get("b")).toBeUndefined();
    expect(await cache.get("a")).toBe(ten);
    expect(await cache.get("c")).toBe(ten);
    expect(await cache.get("d")).toBe(ten);
  });

  it("an entry larger than the whole byte budget is skipped without error and evicts nothing", async () => {
    const cache = new MemoryCache({ maxBytes: 30 });
    await cache.set("a", "small");
    await cache.set("a2", "old value");
    await expect(cache.set("a2", "y".repeat(100))).resolves.toBeUndefined();
    expect(await cache.get("a2")).toBeUndefined();
    expect(await cache.get("a")).toBe("small");
  });

  it("an overwrite frees the old value's bytes", async () => {
    const cache = new MemoryCache({ maxBytes: 25 });
    await cache.set("a", "x".repeat(8));
    for (let i = 0; i < 5; i++) await cache.set("b", "y".repeat(8));
    expect(await cache.get("a")).toBe("x".repeat(8));
  });

  it("bounds by count and size together", async () => {
    const cache = new MemoryCache({ maxEntries: 2, maxBytes: 1000 });
    await cache.set("a", 1);
    await cache.set("b", 2);
    await cache.set("c", 3);
    expect(await cache.get("a")).toBeUndefined();
  });

  it("getEntry reports the expiry", async () => {
    const cache = new MemoryCache({ now: () => 1_000 });
    await cache.set("a", "x", 5);
    await cache.set("b", "y");
    expect(await cache.getEntry("a")).toEqual({ value: "x", expiresAt: 6_000 });
    expect(await cache.getEntry("b")).toEqual({ value: "y", expiresAt: null });
    expect(await cache.getEntry("c")).toBeUndefined();
  });
});

describe("LayeredCache", () => {
  it("reads the front first", async () => {
    const front = new MemoryCache();
    const back = new MemoryCache();
    await front.set("k", "front");
    await back.set("k", "back");
    expect(await new LayeredCache(front, back).get("k")).toBe("front");
  });

  it("falls back to the back and back-fills the front with the remaining life", async () => {
    let t = 10_000;
    const now = () => t;
    const front = new MemoryCache({ now });
    const back = new MemoryCache({ now });
    await back.set("k", "v", 60);
    t += 20_000;
    const layered = new LayeredCache(front, back, now);
    expect(await layered.get("k")).toBe("v");
    expect(await front.getEntry("k")).toEqual({ value: "v", expiresAt: 70_000 });
  });

  it("back-fills an entry that never expires as never expiring", async () => {
    const front = new MemoryCache();
    const back = new MemoryCache();
    await back.set("k", "v");
    await new LayeredCache(front, back).get("k");
    expect(await front.getEntry("k")).toEqual({ value: "v", expiresAt: null });
  });

  it("does not back-fill from a back cache that cannot say when an entry expires", async () => {
    const front = new MemoryCache();
    const back = { get: async () => "v" as never, set: async () => undefined };
    expect(await new LayeredCache(front, back).get("k")).toBe("v");
    expect(await front.get("k")).toBeUndefined();
  });

  it("set writes both layers", async () => {
    const front = new MemoryCache();
    const back = new MemoryCache();
    await new LayeredCache(front, back).set("k", 1, 30);
    expect(await front.get("k")).toBe(1);
    expect(await back.get("k")).toBe(1);
  });

  it("is a miss when neither layer has the key", async () => {
    expect(await new LayeredCache(new MemoryCache(), new MemoryCache()).get("k")).toBeUndefined();
  });
});
