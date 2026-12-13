import { connection } from "next/server";
import { getRun, start } from "workflow/api";
import { publicErrorMessage, validateCiteCheckDeps } from "@spector/brain";
import type { RunMode } from "@spector/core";
import { listLimit, publicRecord } from "@/lib/check-record";
import { reconcile, workflowRuns } from "@/lib/check-history";
import type { CheckStore } from "@/lib/check-store";
import { storeForAccess } from "@/lib/check-access";
import {
  CHECKS_UNAVAILABLE_COPY,
  routeCheckAccess,
  storeViewer,
  type CheckAccess,
} from "@/lib/check-viewer";
import { schedulePurge } from "@/lib/check-retention";
import { assertChecksConfigured, verifyClientFromEnv } from "@/lib/checks-deps";
import {
  checksEnabled,
  checkStoreAllowed,
  DAILY_CAP_COPY,
  NOT_FOUND_COPY,
  parseCheckRequest,
  PASTED_TEXT_NAME,
  SIGN_IN_TO_CHECK_COPY,
  STOP_REASON,
  type DailyRunCounter,
} from "@/lib/checks-server";
import { ChecksEnv } from "@/lib/env";
import { appRunCounter, productionLiveRefusal } from "@/lib/shared-stores";
import { startVisitor } from "@/lib/visitor";
import { citeCheckWorkflow } from "@/workflows/cite-check";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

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

/**
 * Starts a cite check. JSON `{ text, mode? }` or a form upload `{ file, mode? }` (`mode`: "quick" or "thorough"; the old `spectorModel` is still read) (up to
 * 4 MB; the file's text is extracted here, and only text enters the workflow). Answers `{ runId }`; read
 * the run's events from `/api/checks/<runId>/stream`. 404 while checks are off (`checksEnabled`: the
 * flag, and in production a durable run counter). 401 for a visitor where no local store can exist (a deployment).
 */
export async function POST(request: Request) {
  await connection();
  if (!checksEnabled(process.env)) return error(404, NOT_FOUND_COPY);
  // With the firm database on, a check belongs to whoever runs it: the signed-in member, or a visitor
  // (owner, 2026-12-06: checks are free without an account).
  const access = await routeCheckAccess(process.env);
  if (!access) return error(503, CHECKS_UNAVAILABLE_COPY);

  let settings: ChecksEnv;
  try {
    settings = ChecksEnv.parse(process.env);
    validateCiteCheckDeps({
      maxCitations: settings.SPECTOR_MAX_CITATIONS_PER_RUN,
      treatmentWaitCapSeconds: settings.SPECTOR_TREATMENT_WAIT_CAP_SECONDS,
      treatmentMaxCases: settings.SPECTOR_TREATMENT_MAX_CASES,
    });
    assertChecksConfigured(process.env);
  } catch (err) {
    return error(503, publicErrorMessage(err));
  }
  // A member's or visitor's check is reached only through its history row: with no store for them, refuse before a
  // run starts or the day's slot is spent. A visitor where no local store can exist (a deployment: members' checks
  // are in the hosted database) is asked to sign in.
  const store = await storeForAccess(process.env, access);
  if (!store && access.kind === "visitor" && !checkStoreAllowed(process.env))
    return error(401, SIGN_IN_TO_CHECK_COPY);
  if (!store && access.kind !== "open") return error(503, CHECKS_UNAVAILABLE_COPY);
  // Production: the hosted database, its run counter and its spend ledger with a cap, or no run starts.
  if ((await productionLiveRefusal(process.env)) !== null)
    return error(503, CHECKS_UNAVAILABLE_COPY);

  const parsed = await parseCheckRequest(request, {
    env: process.env,
    extractText: (file, name) => verifyClientFromEnv(process.env).documentText(file, name),
  });
  if (!parsed.ok) return error(parsed.status, parsed.message);

  // A run counter that can't be reached refuses the run, with the same answer as any other store failure.
  const started = await dailyRuns(settings.SPECTOR_DAILY_RUN_CAP)
    .tryStart()
    .catch(() => null);
  if (started === null) return error(503, CHECKS_UNAVAILABLE_COPY);
  if (!started) return error(429, DAILY_CAP_COPY);

  try {
    // A visitor's first check sets their visitor cookie. The id goes to the store only, never into the run.
    const ownerId =
      access.kind === "open"
        ? null
        : access.kind === "member"
          ? access.member.userId
          : (access.viewer?.memberId ?? (await startVisitor(process.env)));
    const run = await start(citeCheckWorkflow, [
      {
        documentName: parsed.documentName,
        text: parsed.text,
        mode: parsed.mode,
        spectorModel: parsed.spectorModel,
        maxCitations: settings.SPECTOR_MAX_CITATIONS_PER_RUN,
        treatmentWaitCapSeconds: settings.SPECTOR_TREATMENT_WAIT_CAP_SECONDS,
        treatmentMaxCases: settings.SPECTOR_TREATMENT_MAX_CASES,
        today: new Date().toISOString().slice(0, 10),
      },
    ]);
    try {
      await recordStart(access, store, {
        id: run.runId,
        documentName: parsed.documentName,
        mode: parsed.mode,
        ownerId,
      });
    } catch (err) {
      // A run its runner could never stream, stop or delete (every route needs the row) is cancelled.
      await getRun(run.runId)
        .cancel({ cancelReason: STOP_REASON })
        .catch(() => console.error(`Spector could not cancel unrecorded check ${run.runId}.`));
      throw err;
    }
    // Checks past the retention window go after this answer is sent, at most once an hour.
    schedulePurge(process.env);
    return Response.json({ runId: run.runId });
  } catch (err) {
    return error(500, publicErrorMessage(err));
  }
}

/**
 * Adds the check to history. Never the brief's text. With the firm database off (open access) a store error
 * never fails the start; for a member or a visitor the row is what lets them reach the run, so a failure (or
 * no store) throws.
 */
async function recordStart(
  access: CheckAccess,
  store: CheckStore | null,
  c: { id: string; documentName: string; mode: RunMode; ownerId: string | null },
): Promise<void> {
  try {
    if (!store && access.kind !== "open") throw new Error("No check store");
    await store?.add({
      id: c.id,
      documentName: c.documentName,
      pasted: c.documentName === PASTED_TEXT_NAME,
      mode: c.mode,
      startedAt: new Date().toISOString(),
      ownerId: c.ownerId,
    });
  } catch (err) {
    if (access.kind !== "open") throw err;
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
  const access = await routeCheckAccess(process.env);
  if (!access) return error(503, CHECKS_UNAVAILABLE_COPY);
  const viewer = storeViewer(access);
  const store: CheckStore | null = await storeForAccess(process.env, access);
  if (!store) return error(404, NOT_FOUND_COPY);

  // A visitor with no visitor cookie yet has no checks.
  if (viewer === null) return Response.json({ checks: [] });

  // Checks past the retention window go after this answer is sent, at most once an hour.
  schedulePurge(process.env);

  const raw = new URL(request.url).searchParams.get("limit");
  const limit = listLimit(raw === null ? undefined : Number(raw));
  try {
    const records = await store.list({ limit, viewer });
    const checks = await Promise.all(records.map((r) => reconcile(store, r, workflowRuns)));
    return Response.json({ checks: checks.map((r) => publicRecord(r, viewer)) });
  } catch {
    return error(503, "History couldn't be read. Please try again.");
  }
}
