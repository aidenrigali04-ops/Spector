import { connection } from "next/server";
import { notFound } from "next/navigation";
import { checkStoreFromEnv } from "@/lib/check-store";
import { checkAccess, storeViewer } from "@/lib/check-viewer";
import { readRunEvents, reconcile, workflowRuns } from "@/lib/check-history";
import { flagOn } from "@/lib/env";
import type { ReportMeta } from "@/lib/report";
import { reduceRun } from "@spector/core";
import { CheckReport } from "./check-report";

type Env = Record<string, string | undefined>;

/**
 * `/checks/<id>/report` (server, request-time): who is asking, then the check as they may see it, by the
 * same viewer-scoped store call the check page makes. A check they can't see is not found, the same as an
 * unknown id (and a visitor with no cookie yet has none to see). A running check gets the not-ready line
 * without reading its events.
 */
export async function ReportScreen({ params, env = process.env }: { params: Promise<{ id: string }>; env?: Env }) {
  await connection();
  const access = await checkAccess(env);
  const viewer = storeViewer(access);
  if (viewer === null) notFound();
  const { id } = await params;
  const store = checkStoreFromEnv(env);
  const found = await store?.get(id, viewer);
  if (!store || !found) notFound();
  const record = await reconcile(store, found, workflowRuns);

  const meta: ReportMeta = { documentName: record.documentName, mode: record.mode, state: record.state, checkedAt: record.finishedAt };
  const events = record.state === "running" ? [] : ((await readRunEvents(id)) ?? []);
  return (
    <>
      <title>{`Report: ${record.documentName}`}</title>
      <CheckReport view={reduceRun(events)} meta={meta} checkId={id} fixtureMode={flagOn(env.SPECTOR_FIXTURE_MODE)} />
    </>
  );
}
