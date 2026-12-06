import "server-only";
import { join } from "node:path";
import type { CheckState, RunMode, StatusCounts } from "@spector/core";
import type { CheckRecord } from "@/lib/check-record";
import { isProductionDeployment } from "@/lib/checks-server";
import { sqliteCheckStore } from "./sqlite";

export type { CheckRecord } from "@/lib/check-record";

/** What a start records. Never the brief's text. */
export interface NewCheck {
  id: string;
  documentName: string;
  pasted: boolean;
  mode: RunMode;
  startedAt: string;
}

/** How a check ended. */
export interface Settlement {
  state: Exclude<CheckState, "running">;
  finishedAt: string;
  counts: StatusCounts;
  summary: string;
}

/**
 * The index of checks history reads: one row per check. A run's events stay in the Workflow world; this
 * holds only what a list needs. Phase B swaps it for `verification_runs` behind the same interface.
 */
export interface CheckStore {
  add(c: NewCheck): Promise<void>;
  get(id: string): Promise<CheckRecord | null>;
  /** Newest first; `limit` defaults to 50, at most 200. */
  list(opts?: { limit?: number }): Promise<CheckRecord[]>;
  /** Records how a check ended. Ignored once the record is settled. */
  settle(id: string, s: Settlement): Promise<void>;
}

type Env = Record<string, string | undefined>;
const stores = new Map<string, CheckStore>();

/**
 * The local check store: `<SPECTOR_DATA_DIR or cwd/.spector-data>/checks.db`, one per file. Null in a
 * production deployment and on Vercel (no durable local disk there), which hides every history surface.
 */
export function checkStoreFromEnv(env: Env, cwd: string = process.cwd()): CheckStore | null {
  if (isProductionDeployment(env) || env.VERCEL) return null;
  const dir = env.SPECTOR_DATA_DIR?.trim() || join(cwd, ".spector-data");
  const file = join(dir, "checks.db");
  let store = stores.get(file);
  if (!store) {
    store = sqliteCheckStore(file);
    stores.set(file, store);
  }
  return store;
}
