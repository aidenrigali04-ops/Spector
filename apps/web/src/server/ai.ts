import "server-only";
import {
  ModelRouter,
  bundledRecordings,
  fileRecordings,
  layeredRecordings,
  resolveAiMode,
  type AiModeChoice,
  type GatewayDeps,
  type WorkLog,
  type WorkLogEntry,
} from "@specter/brain";
import type { Json, TablesInsert } from "@specter/db";
import { existsSync } from "node:fs";
import path from "node:path";
import { serverEnv } from "@/lib/env";
import { createServiceSupabase } from "./supabase";

/** Live or replay, and why. Production is always live (see `resolveAiMode`). */
export function aiMode(): AiModeChoice {
  return resolveAiMode(process.env);
}

function toRow(e: WorkLogEntry): TablesInsert<"ai_runs"> {
  return {
    workspace_id: e.workspaceId,
    user_id: e.userId,
    user_label: e.userLabel,
    feature: e.feature,
    matter_id: e.matterId,
    source: e.source,
    recording: e.recording,
    status: e.status,
    requested_model: e.requestedModel,
    model: e.model,
    effort: e.effort,
    input_tokens: e.inputTokens,
    output_tokens: e.outputTokens,
    thinking_tokens: e.thinkingTokens,
    cache_read_tokens: e.cacheReadTokens,
    cache_write_tokens: e.cacheWriteTokens,
    cost_usd: e.costUsd,
    latency_ms: e.latencyMs,
    fell_back: e.fellBack,
    attempts: e.attempts as unknown as Json,
    request: e.request,
    output: (e.output ?? null) as Json,
    error: e.error,
  };
}

/** The AI work log is the `ai_runs` table, written with the server's key: nobody else may add to it. */
const workLog: WorkLog = {
  async append(entry) {
    const { data, error } = await createServiceSupabase().from("ai_runs").insert(toRow(entry)).select("id").single();
    if (error) throw new Error(`Could not record the AI run: ${error.message}`);
    return data.id;
  },
};

/** The recordings folder in the repo, when the app runs from it (development). */
function recordingsDir(): string | undefined {
  const dir = path.resolve(process.cwd(), "../../packages/brain/recordings");
  return existsSync(dir) ? dir : undefined;
}

let router: ModelRouter | undefined;

/** Everything the gateway needs, for this deployment's mode. */
export function gatewayDeps(): GatewayDeps {
  const env = serverEnv();
  const { mode } = aiMode();
  const development = env.SPECTER_ENV === "development";
  const dir = development ? recordingsDir() : undefined;
  const onDisk = dir ? fileRecordings(dir) : undefined;
  return {
    mode,
    model: (router ??= new ModelRouter()),
    recordings: onDisk ? layeredRecordings(onDisk, bundledRecordings) : bundledRecordings,
    workLog,
    recorder: development && env.SPECTER_AI_RECORD === "1" ? onDisk : undefined,
  };
}
