import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { TheoryScreen, TheorySkeleton } from "@/components/theory/theory-screen";
import { viewOnly } from "@/server/crm/view-only";
import { asViewer } from "@/server/sql";
import { theoryPageOn } from "@/server/theory";

// Never the matter's name: a title is sent before the read decides whether the member may see it.
export const metadata: Metadata = { title: "Theory · Matter" };

/** A matter's case theory (its lawyers only) and intake assumptions. Walled or missing: not found. */
export default function MatterTheoryPage({ params }: PageProps<"/matters/[id]/theory">) {
  return (
    <Suspense fallback={<TheorySkeleton />}>
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/matters/[id]/theory">, "params">) {
  const { id } = await params;
  let loaded, looks;
  try {
    [loaded, looks] = await Promise.all([
      asViewer(async (q, v) => {
        const page = await theoryPageOn(q, id);
        return page ? { ...page, timeZone: v.firm.timezone } : null;
      }),
      viewOnly("matter", id),
    ]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load a matter's theory:", error);
    throw error;
  }
  if (!loaded) notFound();
  return <TheoryScreen {...loaded} viewOnly={looks} />;
}
