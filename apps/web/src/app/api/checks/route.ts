import { connection } from "next/server";
import { start } from "workflow/api";
import { publicErrorMessage, validateCiteCheckDeps } from "@spector/brain";
import type { RunMode } from "@spector/core";
import { listLimit, publicRecord } from "@/lib/check-record";
import { reconcile, workflowRuns } from "@/lib/check-history";
import { checkStoreFromEnv, type CheckStore } from "@/lib/check-store";
import { checkAccess, SIGN_IN_TO_RUN_COPY, SIGN_IN_TO_SEE_COPY } from "@/lib/check-viewer";
import { assertChecksConfigured, verifyClientFromEnv } from "@/lib/checks-deps";
import {
  checksEnabled,
  DAILY_CAP_COPY,
  durableRunCounter,
  memoryDailyRunCounter,
  NOT_FOUND_COPY,
  parseCheckRequest,
  PASTED_TEXT_NAME,
  type DailyRunCounter,
} from "@/lib/checks-server";
import { ChecksEnv } from "@/lib/env";
import { citeCheckWorkflow } from "@/workflows/cite-check";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

/**
 * The daily run cap: the durable counter when one is configured (Task 15, Supabase, per user), else an
 * in-memory count per server instance. The in-memory count is never relied on in production:
 * `checksEnabled` keeps checks off there until the durable counter exists.
 */
let counter: { cap: number; counter: DailyRunCounter } | undefined;
function dailyRuns(cap: number): DailyRunCounter {
  const durable = durableRunCounter(process.env);
  if (durable) return durable;
  if (!counter || counter.cap !== cap) counter = { cap, counter: memoryDailyRunCounter(cap) };
  return counter.counter;
}

/**
 * Starts a cite check. JSON `{ text, mode? }` or a form upload `{ file, mode? }` (`mode`: "quick" or "thorough"; the old `spectorModel` is still read) (up to
 * 4 MB; the file's text is extracted here, and only text enters the workflow). Answers `{ runId }`; read
 * the run's events from `/api/checks/<runId>/stream`. 404 while checks are off (`checksEnabled`: the
 * flag, and in production a durable run counter).
 */
export async function POST(request: Request) {
  await connection();
  if (!checksEnabled(process.env)) return error(404, NOT_FOUND_COPY);
  // With the firm database on, a check belongs to the member who runs it.
  const access = await checkAccess(process.env);
  if (!access.signedIn) return error(401, SIGN_IN_TO_RUN_COPY);

  let settings: ChecksEnv;
  try {
    settings = ChecksEnv.parse(process.env);
    validateCiteCheckDeps({
      maxCitations: settings.SPECTOR_MAX_CITATIONS_PER_RUN,
      treatmentWaitCapSeconds: settings.SPECTOR_TREATMENT_WAIT_CAP_SECONDS,
    });
    assertChecksConfigured(process.env);
  } catch (err) {
    return error(503, publicErrorMessage(err));
  }

  const parsed = await parseCheckRequest(request, {
    env: process.env,
    extractText: (file, name) => verifyClientFromEnv(process.env).documentText(file, name),
  });
  if (!parsed.ok) return error(parsed.status, parsed.message);

  if (!(await dailyRuns(settings.SPECTOR_DAILY_RUN_CAP).tryStart())) return error(429, DAILY_CAP_COPY);

  try {
    const run = await start(citeCheckWorkflow, [
      {
        documentName: parsed.documentName,
        text: parsed.text,
        mode: parsed.mode,
        spectorModel: parsed.spectorModel,
        maxCitations: settings.SPECTOR_MAX_CITATIONS_PER_RUN,
        treatmentWaitCapSeconds: settings.SPECTOR_TREATMENT_WAIT_CAP_SECONDS,
        today: new Date().toISOString().slice(0, 10),
      },
    ]);
    await recordStart({ id: run.runId, documentName: parsed.documentName, mode: parsed.mode, ownerId: access.viewer?.memberId ?? null });
    return Response.json({ runId: run.runId });
  } catch (err) {
    return error(500, publicErrorMessage(err));
  }
}

/** Adds the check to history. Never the brief's text, and a store error never fails the start. */
async function recordStart(c: { id: string; documentName: string; mode: RunMode; ownerId: string | null }): Promise<void> {
  try {
    await checkStoreFromEnv(process.env)?.add({
      id: c.id,
      documentName: c.documentName,
      pasted: c.documentName === PASTED_TEXT_NAME,
      mode: c.mode,
      startedAt: new Date().toISOString(),
      ownerId: c.ownerId,
    });
  } catch {
    // History misses this check; the check itself goes on.
  }
}

/**
 * History: `{ checks: CheckRecord[] }`, newest first (`?limit=N`, default 50, at most 200), each settled
 * against its run first. 404 while checks are off or there is no store (a production deployment, Vercel).
 */
export async function GET(request: Request) {
  await connection();
  if (!checksEnabled(process.env)) return error(404, NOT_FOUND_COPY);
  const access = await checkAccess(process.env);
  if (!access.signedIn) return error(401, SIGN_IN_TO_SEE_COPY);
  let store: CheckStore | null;
  try {
    store = checkStoreFromEnv(process.env);
  } catch {
    store = null;
  }
  if (!store) return error(404, NOT_FOUND_COPY);

  const raw = new URL(request.url).searchParams.get("limit");
  const limit = listLimit(raw === null ? undefined : Number(raw));
  try {
    const records = await store.list({ limit, viewer: access.viewer });
    const checks = await Promise.all(records.map((r) => reconcile(store, r, workflowRuns)));
    return Response.json({ checks: checks.map(publicRecord) });
  } catch {
    return error(503, "History couldn't be read. Please try again.");
  }
}
