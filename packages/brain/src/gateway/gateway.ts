import type { Effort } from "../profiles";
import {
  BrainError,
  NO_TOKENS,
  publicErrorMessage,
  type Attempt,
  type RunUsage,
  type StructuredModel,
} from "../providers/types";
import type { AiFeature } from "./features";
import type { AiMode } from "./mode";
import { costOfRun } from "./pricing";
import { recordingKey, type Recording, type RecordingStore, type WritableRecordingStore } from "./recordings";

const MAX_REQUEST = 20_000;
const MAX_ERROR = 500;

/** One attempt as the work log keeps it: the usage, and what it cost when that can be known. */
export interface AttemptLog extends Attempt {
  costUsd: number | null;
}

/** One row of the AI work log (the `ai_runs` table), as the gateway writes it. */
export interface WorkLogEntry {
  workspaceId: string;
  userId: string;
  userLabel: string;
  feature: string;
  matterId: string | null;
  /** live: Claude answered. replay: a recorded response, played back. sample: a hand-written stand-in. */
  source: "live" | "replay" | "sample";
  recording: string | null;
  status: "succeeded" | "refused" | "failed";
  requestedModel: string;
  model: string;
  effort: Effort;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** What the run cost at list prices; a replay shows what the recorded run cost. */
  costUsd: number;
  latencyMs: number;
  fellBack: boolean;
  attempts: AttemptLog[];
  request: string;
  output: unknown;
  error: string | null;
}

/** Where entries go. The web app writes them to `ai_runs` with the server's key. */
export interface WorkLog {
  /** Stores the entry and returns its id. */
  append(entry: WorkLogEntry): Promise<string>;
}

export interface GatewayDeps {
  mode: AiMode;
  /** Answers live runs. */
  model: StructuredModel;
  /** Serves replays. */
  recordings: RecordingStore;
  workLog: WorkLog;
  /** When set, successful live runs are saved here so they can replay (SPECTER_AI_RECORD=1). */
  recorder?: WritableRecordingStore;
  /** Milliseconds, for latency. */
  now?: () => number;
  /** For a recording's timestamp. */
  clock?: () => Date;
}

/** Who asked, and for which matter. */
export interface RunContext {
  workspaceId: string;
  userId: string;
  userLabel: string;
  matterId?: string | null;
  signal?: AbortSignal;
}

export type AiRunResult<O> =
  | { ok: true; runId: string; output: O; entry: WorkLogEntry }
  | { ok: false; runId: string; message: string; entry: WorkLogEntry };

const NO_USAGE: RunUsage = { ...NO_TOKENS, thinkingTokens: 0, attempts: [] };

function usageColumns(usage: RunUsage) {
  const cost = costOfRun(usage);
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    // Thinking is reported for the final attempt only, so it can't exceed the total output; the
    // guard keeps a provider's inconsistency from losing the row.
    thinkingTokens: Math.min(usage.thinkingTokens, usage.outputTokens),
    cacheReadTokens: usage.cacheReadTokens,
    cacheWriteTokens: usage.cacheWrite5mTokens + usage.cacheWrite1hTokens,
    costUsd: cost.usd,
    attempts: usage.attempts.map((a, i) => ({ ...a, costUsd: cost.attempts[i] ?? null })),
  };
}

/**
 * Runs an AI feature and records it in the AI work log: who asked, which model answered, the
 * tokens, the cost and the outcome. Live runs call Claude; replays play a recording back. A run
 * that reached Claude is logged even when it fails, because it may still have cost money.
 * Problems that stop a run before it starts (a bad input, a missing recording) throw instead.
 */
export async function runAiFeature<I, O>(
  feature: AiFeature<I, O>,
  rawInput: unknown,
  ctx: RunContext,
  deps: GatewayDeps,
): Promise<AiRunResult<O>> {
  const input = feature.input.parse(rawInput);
  const now = deps.now ?? (() => performance.now());
  const base = {
    workspaceId: ctx.workspaceId,
    userId: ctx.userId,
    userLabel: ctx.userLabel,
    feature: feature.name,
    matterId: ctx.matterId ?? null,
    request: feature.request(input).slice(0, MAX_REQUEST),
  };

  if (deps.mode === "replay") {
    const key = recordingKey(feature, input);
    const started = now();
    const recording = await deps.recordings.get(key);
    if (!recording) throw new BrainError(`No recording for ${key}. Run it live once with SPECTER_AI_RECORD=1`, "config");
    const output = feature.output.safeParse(recording.output);
    if (!output.success)
      throw new BrainError(`Recording ${key} no longer matches what ${feature.name} returns`, "config");

    const entry: WorkLogEntry = {
      ...base,
      source: recording.origin === "sample" ? "sample" : "replay",
      recording: key,
      status: "succeeded",
      requestedModel: recording.requestedModel,
      model: recording.servedModel,
      effort: recording.effort,
      ...usageColumns(recording.usage),
      latencyMs: Math.round(now() - started),
      fellBack: recording.fellBack,
      output: output.data,
      error: null,
    };
    return { ok: true, runId: await deps.workLog.append(entry), output: output.data, entry };
  }

  const started = now();
  let outcome:
    | { ok: true; data: O; usage: RunUsage; servedModel: string; fellBack: boolean }
    | { ok: false; error: unknown };
  try {
    const result = await deps.model.generate({
      binding: feature.binding,
      system: feature.system(input),
      user: feature.user(input),
      schema: feature.output,
      maxTokens: feature.maxTokens,
      signal: ctx.signal,
    });
    outcome = {
      ok: true,
      data: result.data,
      usage: result.usage,
      servedModel: result.servedModel,
      fellBack: result.servedByFallback,
    };
  } catch (error) {
    outcome = { ok: false, error };
  }
  const latencyMs = Math.round(now() - started);

  if (!outcome.ok) {
    const err = outcome.error;
    const brain = err instanceof BrainError ? err : undefined;
    const usage = brain?.usage ?? NO_USAGE;
    const entry: WorkLogEntry = {
      ...base,
      source: "live",
      recording: null,
      status: brain?.code === "refusal" ? "refused" : "failed",
      requestedModel: feature.binding.model,
      model: brain?.servedModel ?? feature.binding.model,
      effort: feature.binding.effort,
      ...usageColumns(usage),
      latencyMs,
      fellBack: usage.attempts.length > 1,
      output: null,
      error: (brain?.message ?? "Unexpected error").slice(0, MAX_ERROR),
    };
    return { ok: false, runId: await deps.workLog.append(entry), message: publicErrorMessage(err), entry };
  }

  const entry: WorkLogEntry = {
    ...base,
    source: "live",
    recording: null,
    status: "succeeded",
    requestedModel: feature.binding.model,
    model: outcome.servedModel,
    effort: feature.binding.effort,
    ...usageColumns(outcome.usage),
    latencyMs,
    fellBack: outcome.fellBack,
    output: outcome.data,
    error: null,
  };
  const runId = await deps.workLog.append(entry);

  if (deps.recorder) {
    const recording: Recording = {
      key: recordingKey(feature, input),
      origin: "live",
      recordedAt: (deps.clock?.() ?? new Date()).toISOString(),
      requestedModel: entry.requestedModel,
      servedModel: entry.model,
      effort: entry.effort,
      fellBack: entry.fellBack,
      latencyMs,
      usage: outcome.usage,
      output: outcome.data,
    };
    // Saving a recording is a development convenience: it never fails a run that succeeded.
    await deps.recorder.put(recording).catch((err: unknown) => {
      console.warn(`[specter] Could not save recording ${recording.key}`, err);
    });
  }

  return { ok: true, runId, output: outcome.data, entry };
}
