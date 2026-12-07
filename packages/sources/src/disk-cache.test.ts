import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DiskCache, SOURCE_CACHE_SCHEMA } from "./disk-cache";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "spector-disk-cache-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const fileFor = (key: string) => {
  const hex = createHash("sha256").update(`${SOURCE_CACHE_SCHEMA}\n${key}`).digest("hex");
  return join(root, hex.slice(0, 2), hex);
};

describe("DiskCache", () => {
  it("stores one file per key, named by the sha256 of the key and sharded by its first two characters", async () => {
    const cache = new DiskCache(root, { now: () => 1_000 });
    await cache.set("cl:opinion:1", { text: "x" }, 10);
    const file = fileFor("cl:opinion:1");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ v: 1, expiresAt: 11_000, value: { text: "x" } });
    expect(readFileSync(file, "utf8")).not.toContain("cl:opinion:1");
  });

  it("the file name hashes the value schema with the key, so a schema bump never reads old shapes", async () => {
    await new DiskCache(root).set("k", 1);
    expect(existsSync(fileFor("k"))).toBe(true);
    expect(await new DiskCache(root, { schema: `${SOURCE_CACHE_SCHEMA}-next` }).get("k")).toBeUndefined();
  });

  it("reads back what it wrote, with its expiry", async () => {
    const cache = new DiskCache(root, { now: () => 1_000 });
    await cache.set("a", [1, 2]);
    expect(await cache.get("a")).toEqual([1, 2]);
    expect(await cache.getEntry("a")).toEqual({ value: [1, 2], expiresAt: null });
    expect(await cache.get("missing")).toBeUndefined();
  });

  it("an entry written by one instance is read by a second (another process)", async () => {
    await new DiskCache(root).set("shared", "yes", 60);
    expect(await new DiskCache(root).get("shared")).toBe("yes");
  });

  it("an expired entry is a miss and is removed", async () => {
    let t = 1_000;
    const cache = new DiskCache(root, { now: () => t });
    await cache.set("a", 1, 5);
    t = 6_000;
    expect(await cache.get("a")).toBeUndefined();
    expect(existsSync(fileFor("a"))).toBe(false);
  });

  it("a corrupt file is a miss and is removed", async () => {
    const cache = new DiskCache(root);
    await cache.set("a", 1);
    writeFileSync(fileFor("a"), "{not json");
    expect(await cache.get("a")).toBeUndefined();
    expect(existsSync(fileFor("a"))).toBe(false);
  });

  it("a file of another version, or the wrong shape, is a miss and is removed", async () => {
    const cache = new DiskCache(root);
    for (const body of [{ v: 2, expiresAt: null, value: 1 }, { v: 1, expiresAt: "soon", value: 1 }, { v: 1, expiresAt: null }]) {
      await cache.set("a", 1);
      writeFileSync(fileFor("a"), JSON.stringify(body));
      expect(await cache.get("a")).toBeUndefined();
      expect(existsSync(fileFor("a"))).toBe(false);
    }
  });

  it("a write that cannot happen is a no-op, never an error", async () => {
    const blocked = join(root, "file");
    writeFileSync(blocked, "a file where the root directory should be");
    const cache = new DiskCache(blocked);
    await expect(cache.set("a", 1)).resolves.toBeUndefined();
    await expect(cache.get("a")).resolves.toBeUndefined();
    await expect(cache.prune()).resolves.toBe(0);
  });

  it("leaves no temp file behind after a write", async () => {
    const cache = new DiskCache(root);
    await cache.set("a", 1);
    const shard = readdirSync(root)[0]!;
    expect(readdirSync(join(root, shard))).toEqual([fileFor("a").split("/").pop()]);
  });

  it("prune deletes expired entries and stale temp files and returns the count", async () => {
    let t = Date.now();
    const cache = new DiskCache(root, { now: () => t });
    await cache.set("old", 1, 5);
    await cache.set("live", 2, 3600);
    await cache.set("forever", 3);
    const shard = join(root, "ab");
    mkdirSync(shard, { recursive: true });
    const staleTmp = join(shard, "abc.123.tmp");
    writeFileSync(staleTmp, "partial");
    const old = new Date(t - 10 * 60_000);
    utimesSync(staleTmp, old, old);
    const freshTmp = join(shard, "abd.456.tmp"); // another process may be writing it now
    writeFileSync(freshTmp, "partial");
    t += 10_000;
    expect(await cache.prune()).toBe(2);
    expect(existsSync(fileFor("old"))).toBe(false);
    expect(existsSync(staleTmp)).toBe(false);
    expect(existsSync(freshTmp)).toBe(true);
    expect(await cache.get("live")).toBe(2);
    expect(await cache.get("forever")).toBe(3);
  });

  it("prune of a cache that was never written is 0", async () => {
    expect(await new DiskCache(join(root, "nothing-here")).prune()).toBe(0);
  });
});
