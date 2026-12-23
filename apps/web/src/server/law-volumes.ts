import "server-only";
import { getVolumeIndex, MemoryCache, type SourceDeps, type SourceResult, type VolumeIndex } from "@spector/sources";

/*
 * Volumes of law reports for the public citation checker (S21), read from Harvard's Caselaw Access Project. Anyone can
 * ask, so three things keep it small: volumes stay in memory once read, only a few are read at a time, and one visitor
 * can ask for only so many in ten minutes. The route also has each volume kept at the edge, so most requests never get
 * here. Nothing is written down: a visitor is a count held in memory for those ten minutes.
 */

/** Harvard asks nobody for a key, so be a quiet guest: a few files at a time, and a short line behind them. */
const AT_ONCE = 4;
const WAITING = 40;
export const VOLUMES_PER_VISITOR = 300;
const WINDOW_MS = 10 * 60 * 1000;

let reading = 0;
const line: (() => void)[] = [];

/** `fetch`, one of a few at a time, counted until the whole file is in: a volume is 2 to 6 MB. */
const inTurn: typeof fetch = async (input, init) => {
  if (reading >= AT_ONCE) {
    if (line.length >= WAITING) throw new Error("too many volumes waiting");
    await new Promise<void>((next) => line.push(next));
  }
  reading += 1;
  try {
    const res = await fetch(input, init);
    return new Response(await res.arrayBuffer(), { status: res.status, headers: res.headers });
  } finally {
    reading -= 1;
    line.shift()?.();
  }
};

const deps: SourceDeps = { fetch: inTurn, cache: new MemoryCache({ maxBytes: 48 * 1024 * 1024, maxEntries: 400 }), timeoutMs: 25_000 };

export const lawVolume = (slug: string, volume: number): Promise<SourceResult<VolumeIndex>> => getVolumeIndex(slug, volume, deps);

const asked = new Map<string, { count: number; until: number }>();

/** Counts one request from a visitor; false when they've had their share for now. */
export function mayAsk(visitor: string, now = Date.now()): boolean {
  if (asked.size > 5000) for (const [key, seen] of asked) if (seen.until <= now) asked.delete(key);
  const seen = asked.get(visitor);
  if (!seen || seen.until <= now) {
    asked.set(visitor, { count: 1, until: now + WINDOW_MS });
    return true;
  }
  seen.count += 1;
  return seen.count <= VOLUMES_PER_VISITOR;
}
