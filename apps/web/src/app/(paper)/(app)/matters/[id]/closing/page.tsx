import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClosingNotYet, ClosingSkeleton, MatterClosingView } from "@/components/crm/matter-closing";
import { matterClosing } from "@/server/crm/closing";
import { getViewer } from "@/server/viewer";

// Never the matter's name: a title is sent before the read decides whether the member may see it.
export const metadata: Metadata = { title: "Closing · Matter" };

/** What's left before a matter closes, and how it closed. Walled or missing: not found. */
export default function MatterClosingPage({ params }: PageProps<"/matters/[id]/closing">) {
  return (
    <Suspense fallback={<ClosingSkeleton />}>
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/matters/[id]/closing">, "params">) {
  const { id } = await params;
  const [data, viewer] = await Promise.all([matterClosing(id), getViewer()]);
  if (!data) notFound();
  if (data === "not_yet") return <ClosingNotYet matterId={id} />;
  return <MatterClosingView data={data} viewerId={viewer.id} timeZone={viewer.firm.timezone} now={new Date().toISOString()} />;
}
