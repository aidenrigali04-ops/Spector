import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { listRecoveryJobs } from "@spector/db";
import { PageBody } from "@/components/shell/page-body";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { Callout } from "@/components/ui";
import { RecoveryList, type RecoveryRow } from "@/components/workflows/recovery-list";
import { navFeatures } from "@/lib/checks-server";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember, foundationOn } from "@/lib/member";
import { asViewer } from "@/server/sql";
import { canRecover, workflowEventsOn } from "@/server/workflows/events";

export const metadata: Metadata = { title: "Stopped background work" };

/** The firm's stopped background jobs, for its owners and admins. Not found while it is off, or for anyone else. */
export default function RecoveryRoute() {
  return (
    <Suspense fallback={null}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  await connection();
  if (!foundationOn(process.env) || !workflowEventsOn(process.env)) notFound();
  const nav = navFeatures(process.env);
  let rows: RecoveryRow[];
  try {
    const [member, timeZone, db] = await Promise.all([currentMember(), asViewer(async (_q, v) => v.firm.timezone), firmDbFromEnv(process.env)]);
    if (!member || !db || !canRecover(member.role)) notFound();
    const when = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    rows = (await listRecoveryJobs(db, member)).map((j) => ({ ...j, stoppedLabel: when.format(new Date(j.stoppedAt)) }));
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load the recovery list:", err);
    return (
      <WithMember>
        <PageFrame title="Stopped background work" nav={nav}>
          <Callout tone="danger" title="This list couldn't be loaded">
            Reload the page to try again.
          </Callout>
        </PageFrame>
      </WithMember>
    );
  }
  return (
    <WithMember>
      <PageFrame title="Stopped background work" nav={nav}>
        <PageBody className="items-start">
          <RecoveryList initial={rows} />
        </PageBody>
      </PageFrame>
    </WithMember>
  );
}
