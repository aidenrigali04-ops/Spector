import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { BrainError } from "../providers/types";
import { BUNDLED_RECORDINGS } from "./bundled";

/** `feature@version`, plus the first 12 hex digits of the input's hash when the input has any. */
export const RECORDING_KEY = /^[a-z][a-z_]*@[0-9]+(-[0-9a-f]{12})?$/;

const count = z.number().int().nonnegative();
const tokens = {
  inputTokens: count,
  outputTokens: count,
  cacheReadTokens: count,
  cacheWrite5mTokens: count,
  cacheWrite1hTokens: count,
};

const UsageSchema = z.object({
  ...tokens,
  thinkingTokens: count,
  attempts: z.array(z.object({ model: z.string().min(1), ...tokens, billed: z.boolean().nullable() })),
});

/**
 * A response kept for replay, so screens and tests run without calling Claude. `live` recordings
 * are real responses saved from a live run. `sample` recordings are written by hand as stand-ins
 * until a live run replaces them: they carry no usage, cost nothing, and the work log labels every
 * replay of one as a sample, never as Claude's answer.
 */
export const RecordingSchema = z
  .object({
    key: z.string().regex(RECORDING_KEY),
    origin: z.enum(["live", "sample"]),
    note: z.string().optional(),
    recordedAt: z.iso.datetime(),
    requestedModel: z.string().min(1),
    servedModel: z.string().min(1),
    effort: z.enum(["low", "medium", "high", "xhigh", "max"]),
    fellBack: z.boolean(),
    latencyMs: count,
    usage: UsageSchema,
    output: z.unknown(),
  })
  .refine(
    (r) =>
      r.origin === "live" ||
      (r.usage.attempts.length === 0 &&
        r.usage.inputTokens + r.usage.outputTokens + r.usage.thinkingTokens + r.usage.cacheReadTokens === 0 &&
        r.usage.cacheWrite5mTokens + r.usage.cacheWrite1hTokens === 0),
    { message: "A sample recording has no usage: no model produced it", path: ["usage"] },
  );

export type Recording = z.infer<typeof RecordingSchema>;

/** JSON with object keys sorted, so equal inputs hash equally whatever order their keys came in. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function isEmpty(input: unknown): boolean {
  return (
    input === undefined ||
    input === null ||
    (typeof input === "object" && !Array.isArray(input) && Object.keys(input).length === 0)
  );
}

export function recordingKey(feature: { name: string; version: number }, input: unknown): string {
  const base = `${feature.name}@${feature.version}`;
  if (isEmpty(input)) return base;
  return `${base}-${createHash("sha256").update(canonicalJson(input)).digest("hex").slice(0, 12)}`;
}

export interface RecordingStore {
  get(key: string): Promise<Recording | undefined>;
}

export interface WritableRecordingStore extends RecordingStore {
  put(recording: Recording): Promise<void>;
}

function parseRecording(raw: unknown, where: string): Recording {
  const parsed = RecordingSchema.safeParse(raw);
  if (!parsed.success) throw new BrainError(`Recording ${where} is not valid`, "config", { cause: parsed.error });
  return parsed.data;
}

/** Recordings held in memory; each must be valid, and keys must be unique. */
export function memoryRecordings(raw: readonly unknown[]): RecordingStore {
  const byKey = new Map<string, Recording>();
  for (const [i, item] of raw.entries()) {
    const recording = parseRecording(item, `#${i}`);
    if (byKey.has(recording.key)) throw new BrainError(`Two recordings share the key ${recording.key}`, "config");
    byKey.set(recording.key, recording);
  }
  return { get: async (key) => byKey.get(key) };
}

/** The recordings shipped with the app (packages/brain/recordings), for replays without Claude. */
export const bundledRecordings: RecordingStore = memoryRecordings(BUNDLED_RECORDINGS);

/**
 * Recordings as `<key>.json` files in a folder, for development: with SPECTER_AI_RECORD=1, live runs
 * are saved here and replay from the next run on. Commit a file and list it in `bundled.ts` to ship it.
 */
export function fileRecordings(dir: string): WritableRecordingStore {
  const pathOf = (key: string) => {
    if (!RECORDING_KEY.test(key)) throw new BrainError(`Not a recording key: ${key}`, "config");
    return join(dir, `${key}.json`);
  };
  return {
    async get(key) {
      let text: string;
      try {
        text = await readFile(pathOf(key), "utf8");
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        throw err;
      }
      return parseRecording(JSON.parse(text), key);
    },
    async put(recording) {
      const path = pathOf(parseRecording(recording, recording.key).key);
      await mkdir(dir, { recursive: true });
      // Write beside, then rename: a reader never sees half a file.
      const temp = `${path}.${process.pid}.tmp`;
      await writeFile(temp, `${JSON.stringify(recording, null, 2)}\n`, "utf8");
      await rename(temp, path);
    },
  };
}

/** Looks in each store in turn; the first that has the key wins. */
export function layeredRecordings(...stores: RecordingStore[]): RecordingStore {
  return {
    async get(key) {
      for (const store of stores) {
        const found = await store.get(key);
        if (found) return found;
      }
      return undefined;
    },
  };
}
