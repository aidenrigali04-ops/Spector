import "server-only";
import { start } from "workflow/api";
import { profileForMode, publicErrorMessage, validateCiteCheckDeps } from "@spector/brain";
import type { RunMode } from "@spector/core";
import { CHECKS_UNAVAILABLE_COPY } from "@/lib/check-viewer";
import { assertChecksConfigured } from "@/lib/checks-deps";
import { checksEnabled, DAILY_CAP_COPY, NOT_FOUND_COPY, type DailyRunCounter } from "@/lib/checks-server";
import { ChecksEnv } from "@/lib/env";
import { appRunCounter, productionLiveRefusal } from "@/lib/shared-stores";
import { citeCheckWorkflow } from "@/workflows/cite-check";

type Env = Record<string, string | undefined>;

/**
 * The one way a cite check starts, for the site's start route and the connector: the same settings, the same
 * production refusals, the same daily cap, the same workflow input. Nothing here knows who is asking; the caller
 * decides that first and records the run afterwards.
 */
export type StartRefusal = { ok: false; status: 404 | 429 | 500 | 503; message: string };
const refuse = (status: StartRefusal["status"], message: string): StartRefusal => ({ ok: false, status, message });

/**
 * The daily run cap, `appRunCounter`: the firm database's count (the hosted database's, shared by every
 * instance), otherwise an in-memory count per server instance. The in-memory count is never relied on in
 * production: `checksEnabled` keeps checks off there until the hosted counter is configured, and
 * `appRunCounter` refuses there without it.
 */
let counter: { cap: number; counter: DailyRunCounter } | undefined;
function dailyRuns(cap: number): DailyRunCounter {
  if (!counter || counter.cap !== cap) counter = { cap, counter: appRunCounter(cap) };
  return counter.counter;
}

/** The check settings, validated, with every dependency a run needs configured; or the 503 that says why not. */
export function checkSettings(env: Env): { ok: true; settings: ChecksEnv } | StartRefusal {
  try {
    const settings = ChecksEnv.parse(env);
    validateCiteCheckDeps({
      maxCitations: settings.SPECTOR_MAX_CITATIONS_PER_RUN,
      treatmentWaitCapSeconds: settings.SPECTOR_TREATMENT_WAIT_CAP_SECONDS,
      treatmentMaxCases: settings.SPECTOR_TREATMENT_MAX_CASES,
    });
    assertChecksConfigured(env);
    return { ok: true, settings };
  } catch (err) {
    return refuse(503, publicErrorMessage(err));
  }
}

export interface CheckToStart {
  documentName: string;
  text: string;
  mode: RunMode;
}

/**
 * Counts the run against the day's cap and starts the workflow. 429 at the cap; 503 when the counter can't be
 * reached (a run is never started uncounted); 500 when the workflow won't start.
 */
export async function countAndStart(settings: ChecksEnv, c: CheckToStart): Promise<{ ok: true; runId: string } | StartRefusal> {
  // A run counter that can't be reached refuses the run, with the same answer as any other store failure.
  const started = await dailyRuns(settings.SPECTOR_DAILY_RUN_CAP)
    .tryStart()
    .catch(() => null);
  if (started === null) return refuse(503, CHECKS_UNAVAILABLE_COPY);
  if (!started) return refuse(429, DAILY_CAP_COPY);
  try {
    const run = await start(citeCheckWorkflow, [
      {
        documentName: c.documentName,
        text: c.text,
        mode: c.mode,
        spectorModel: profileForMode(c.mode),
        maxCitations: settings.SPECTOR_MAX_CITATIONS_PER_RUN,
        treatmentWaitCapSeconds: settings.SPECTOR_TREATMENT_WAIT_CAP_SECONDS,
        treatmentMaxCases: settings.SPECTOR_TREATMENT_MAX_CASES,
        today: new Date().toISOString().slice(0, 10),
      },
    ]);
    return { ok: true, runId: run.runId };
  } catch (err) {
    return refuse(500, publicErrorMessage(err));
  }
}

/** The whole start, for a caller with no steps of its own between the gates (the connector). */
export async function startCheckRun(env: Env, c: CheckToStart): Promise<{ ok: true; runId: string } | StartRefusal> {
  if (!checksEnabled(env)) return refuse(404, NOT_FOUND_COPY);
  const ready = checkSettings(env);
  if (!ready.ok) return ready;
  // Production: the hosted database, its run counter and its spend ledger with a cap, or no run starts.
  if ((await productionLiveRefusal(env)) !== null) return refuse(503, CHECKS_UNAVAILABLE_COPY);
  return countAndStart(ready.settings, c);
}
