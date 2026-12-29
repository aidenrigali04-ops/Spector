import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { CaseOutbox, CaseOutboxSkeleton } from "@/components/releases/case-outbox";
import { viewOnly } from "@/server/crm/view-only";
import { listReleasesOn, outboxContextOn } from "@/server/releases";
import { asViewer } from "@/server/sql";

// Never the matter's name: a title is sent before the read decides whether the member may see it.
export const metadata: Metadata = { title: "Outbox · Matter" };

/**
 * A matter's outbox: advice, filings and client messages wait here for a lawyer's approval of exactly what goes and
 * to whom, then are handed off by copying, and the firm records whether they arrived. Walled or missing: not found.
 */
export default function MatterOutboxPage({ params }: PageProps<"/matters/[id]/outbox">) {
  return (
    <Suspense fallback={<CaseOutboxSkeleton />}>
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/matters/[id]/outbox">, "params">) {
  const { id } = await params;
  let loaded;
  let looks;
  try {
    [loaded, looks] = await Promise.all([asViewer(async (q, v) => {
      const context = await outboxContextOn(q, id);
      if (!context) return null;
      return { ...context, releases: await listReleasesOn(q, id), viewerId: v.id, timeZone: v.firm.timezone };
    }), viewOnly("matter", id)]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load a matter's outbox:", error);
    throw error;
  }
  if (!loaded) notFound();
  return <CaseOutbox {...loaded} viewOnly={looks} />;
}
