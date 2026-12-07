import { createHash, randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CacheEntry, SourceCache } from "./cache";

/**
 * The shape of the values sources cache (`ClCluster`, `OpinionText`, `CapCaseMeta`, ...). It is hashed into
 * every file name, so bump it whenever a cached value type changes and old files are simply never read.
 */
export const SOURCE_CACHE_SCHEMA = "sources-1";

const VERSION = 1;
const TMP_SUFFIX = ".tmp";
/** A temp file younger than this may be another process's write in flight, so `prune` leaves it. */
const STALE_TMP_MS = 60_000;

interface Envelope {
  v: number;
  expiresAt: number | null;
  value: unknown;
}

function isEnvelope(x: unknown): x is Envelope {
  if (typeof x !== "object" || x === null) return false;
  const e = x as Record<string, unknown>;
  return (
    e.v === VERSION &&
    "value" in e &&
    (e.expiresAt === null || (typeof e.expiresAt === "number" && Number.isFinite(e.expiresAt)))
  );
}

/**
 * A cache on local disk that outlives the process and is shared by every process using the same root: one
 * JSON file per key, `<root>/<sha256[0..2]>/<sha256>` (the hash of the schema and the key), holding `{ v: 1, expiresAt, value }` and not the key.
 * Writes are atomic (temp file, then rename). It never fails a look-up: any read, parse, version or write
 * error is a miss or a no-op, and a corrupt, wrong-version or expired file is removed when read.
 */
export class DiskCache implements SourceCache {
  private readonly now: () => number;
  private readonly schema: string;

  constructor(
    private readonly root: string,
    options: { now?: () => number; schema?: string } = {},
  ) {
    this.now = options.now ?? Date.now;
    this.schema = options.schema ?? SOURCE_CACHE_SCHEMA;
  }

  private pathFor(key: string): { dir: string; file: string } {
    const hex = createHash("sha256").update(`${this.schema}\n${key}`).digest("hex");
    const dir = join(this.root, hex.slice(0, 2));
    return { dir, file: join(dir, hex) };
  }

  // A file another process renames into place between our read and our rm can be removed: only a miss.
  /** The entry in `file`; removes the file (and says so) if it is unreadable as an entry or has expired. */
  private async read(file: string): Promise<CacheEntry<unknown> | "missing" | "removed"> {
    let text: string;
    try {
      text = await readFile(file, "utf8");
    } catch {
      return "missing";
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    if (!isEnvelope(parsed) || (parsed.expiresAt !== null && parsed.expiresAt <= this.now())) {
      await rm(file, { force: true }).catch(() => undefined);
      return "removed";
    }
    return { value: parsed.value, expiresAt: parsed.expiresAt };
  }

  async getEntry<T>(key: string): Promise<CacheEntry<T> | undefined> {
    const entry = await this.read(this.pathFor(key).file);
    return typeof entry === "string" ? undefined : (entry as CacheEntry<T>);
  }

  async get<T>(key: string): Promise<T | undefined> {
    return (await this.getEntry<T>(key))?.value;
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    const { dir, file } = this.pathFor(key);
    const envelope: Envelope = {
      v: VERSION,
      expiresAt: ttlSeconds === undefined ? null : this.now() + ttlSeconds * 1000,
      value,
    };
    const tmp = `${file}.${process.pid}.${randomBytes(6).toString("hex")}${TMP_SUFFIX}`;
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(tmp, JSON.stringify(envelope));
      await rename(tmp, file);
    } catch {
      await rm(tmp, { force: true }).catch(() => undefined);
    }
  }

  /** Deletes expired (and unreadable) entries and stale temp files; returns how many files it deleted. */
  async prune(): Promise<number> {
    let removed = 0;
    let shards: string[];
    try {
      shards = await readdir(this.root);
    } catch {
      return 0;
    }
    for (const shard of shards) {
      let names: string[];
      try {
        names = await readdir(join(this.root, shard));
      } catch {
        continue;
      }
      for (const name of names) {
        const file = join(this.root, shard, name);
        try {
          if (name.endsWith(TMP_SUFFIX)) {
            if ((await stat(file)).mtimeMs <= this.now() - STALE_TMP_MS) {
              await rm(file, { force: true });
              removed++;
            }
          } else if ((await this.read(file)) === "removed") {
            removed++;
          }
        } catch {
          // A file another process removed or is replacing: leave it.
        }
      }
    }
    return removed;
  }
}
