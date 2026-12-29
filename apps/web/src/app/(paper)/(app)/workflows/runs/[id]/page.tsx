import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import type { WorkflowRunView } from "@spector/core";
import { getWorkflowRunIn } from "@spector/db";
import { ViewOnlyBanner } from "@/components/crm/view-only-banner";
import { PageBody } from "@/components/shell/page-body";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { Callout } from "@/components/ui";
import { ReviewPanel } from "@/components/workflows/review-panel";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { firmMembers } from "@/server/crm/members";
import { viewOnly } from "@/server/crm/view-only";
import { asViewer } from "@/server/sql";
import { workflowReviewOn } from "@/server/workflows/review";

export const metadata: Metadata = { title: "Review changes" };

/** One run's proposed changes, for a person to approve, edit or skip. Not found while review is off. */
export default function RunRoute({ params }: PageProps<"/workflows/runs/[id]">) {
  return (
    <Suspense fallback={null}>
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/workflows/runs/[id]">, "params">) {
  await connection();
  if (!foundationOn(process.env) || !workflowReviewOn(process.env)) notFound();
  const { id } = await params;
  const nav = navFeatures(process.env);
  let found: { run: WorkflowRunView | null; timeZone: string };
  let members: Awaited<ReturnType<typeof firmMembers>>;
  try {
    [found, members] = await Promise.all([
      asViewer(async (q, v) => ({ run: await getWorkflowRunIn(q, { userId: v.id, firmId: v.firm.id }, id), timeZone: v.firm.timezone })),
      firmMembers(),
    ]);
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load a run:", err);
    return (
      <WithMember>
        <PageFrame title="Review changes" nav={nav}>
          <Callout tone="danger" title="These changes couldn't be loaded">
            Reload the page to try again.
          </Callout>
        </PageFrame>
      </WithMember>
    );
  }
  // A run the reader can't see reads exactly as one that doesn't exist.
  if (!found.run) notFound();
  const object = found.run.matterId ? "matter" : "client";
  const viewed = found.run.viewOnly ? await viewOnly(object, found.run.matterId ?? found.run.clientId) : null;
  return (
    <WithMember>
      <PageFrame title="Review changes" nav={nav}>
        {viewed ? <ViewOnlyBanner object={object} {...viewed} /> : null}
        <PageBody className="items-start">
          <ReviewPanel initial={found.run} members={members.map((m) => ({ id: m.id, name: m.name }))} timeZone={found.timeZone} />
        </PageBody>
      </PageFrame>
    </WithMember>
  );
}
