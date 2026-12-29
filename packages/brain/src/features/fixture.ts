import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BrainError, type StructuredModel, type StructuredRequest, type StructuredResult, userText } from "../providers/types";
import type { WorkPurpose } from "../worklog/purposes";

/**
 * What a feature's call answers in development and in tests: its recording, found from the user turn, before the
 * feature's own checks run on it. Null when there is none for this turn.
 */
export type RecordedReply = (user: string) => unknown;

/** Thrown for a turn nobody recorded an answer to: said as it is on a local copy, and never met on a live one. */
export class NoRecordingError extends BrainError {
  constructor() {
    super("No recorded answer for this.", "provider");
    this.name = "NoRecordingError";
  }
}

/** Stands in for every feature's model call in fixture mode and in tests, by the call's purpose. Never paid, never a judgment. */
export class FixtureFeatureModel implements StructuredModel {
  calls = 0;

  constructor(private readonly replies: Partial<Record<WorkPurpose, RecordedReply>>) {}

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls += 1;
    const reply = this.replies[req.context?.purpose ?? "unspecified"]?.(userText(req.user)) ?? null;
    if (reply === null) throw new NoRecordingError();
    return { data: req.schema.parse(reply), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
  }
}

/**
 * A committed recording (`packages/evals/fixtures/features/<name>.json`). Found with `path`, not `new URL(...)`, which
 * a bundler treats as an asset; a bundled app runs from apps/web, so the working directory is tried too.
 */
export function readRecording(name: string): unknown {
  const file = join("evals", "fixtures", "features", `${name}.json`);
  const found = [
    join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", file),
    resolve(process.cwd(), "packages", file),
    resolve(process.cwd(), "..", "..", "packages", file),
  ].find((path) => existsSync(path));
  if (!found) throw new Error(`The recording ${name} was not found.`);
  return JSON.parse(readFileSync(found, "utf8"));
}
