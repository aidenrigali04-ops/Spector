import { connection } from "next/server";
import { start } from "workflow/api";
import { publicErrorMessage, validateCiteCheckDeps } from "@spector/brain";
import { assertChecksConfigured, verifyClientFromEnv } from "@/lib/checks-deps";
import {
  checksEnabled,
  DAILY_CAP_COPY,
  memoryDailyRunCounter,
  NOT_FOUND_COPY,
  parseCheckRequest,
  type DailyRunCounter,
} from "@/lib/checks-server";
import { ChecksEnv } from "@/lib/env";
import { citeCheckWorkflow } from "@/workflows/cite-check";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

/**
 * The daily run cap. No accounts yet, so this counts in memory per server instance; Task 15 replaces it
 * with a Supabase-backed counter per user.
 */
let counter: { cap: number; counter: DailyRunCounter } | undefined;
function dailyRuns(cap: number): DailyRunCounter {
  if (!counter || counter.cap !== cap) counter = { cap, counter: memoryDailyRunCounter(cap) };
  return counter.counter;
}

/**
 * Starts a cite check. JSON `{ text, spectorModel? }` or a form upload `{ file, spectorModel? }` (up to
 * 4 MB; the file's text is extracted here, and only text enters the workflow). Answers `{ runId }`; read
 * the run's events from `/api/checks/<runId>/stream`. 404 while SPECTOR_CHECKS_ENABLED is off.
 */
export async function POST(request: Request) {
  await connection();
  if (!checksEnabled(process.env)) return error(404, NOT_FOUND_COPY);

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
        spectorModel: parsed.spectorModel,
        maxCitations: settings.SPECTOR_MAX_CITATIONS_PER_RUN,
        treatmentWaitCapSeconds: settings.SPECTOR_TREATMENT_WAIT_CAP_SECONDS,
        today: new Date().toISOString().slice(0, 10),
      },
    ]);
    return Response.json({ runId: run.runId });
  } catch (err) {
    return error(500, publicErrorMessage(err));
  }
}
