import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { segmentHref } from "@spector/core";
import { ProductLogo } from "@/components/brand/logos";
import { RecordIndex } from "@/components/crm/record-index";
import { CreateSegmentButton, SegmentCrumbs, SegmentsList, SegmentsLoadError, SegmentsSkeleton } from "@/components/crm/segments";
import { listSegments, type SegmentRow } from "@/server/crm/segments";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Segments" };

/**
 * Segments, from the indexes' Actions: the firm's lists of clients, people and matters. Opening one
 * shows its index filtered by it. The frame shows at once; the list streams in.
 */
export default function SegmentsPage() {
  return (
    <RecordIndex logo={<ProductLogo product="clients" size={28} />} title="Segments" actions={<CreateSegmentButton />}>
      <SegmentCrumbs />
      <p className="px-4 pt-1 text-sm text-muted md:px-6">
        Lists of clients, people or matters. A fixed segment holds the records added to it; one from filters holds whatever matches them now.
      </p>
      <Suspense fallback={<SegmentsSkeleton />}>
        <SegmentsLoader />
      </Suspense>
    </RecordIndex>
  );
}

async function SegmentsLoader() {
  let loaded: [SegmentRow[], Awaited<ReturnType<typeof getViewer>>];
  try {
    loaded = await Promise.all([listSegments(), getViewer()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load Segments:", error);
    return <SegmentsLoadError />;
  }
  const [segments, viewer] = loaded;
  return (
    <SegmentsList
      segments={segments.map((s) => ({ ...s, href: segmentHref(s.object, s.id) }))}
      now={new Date().toISOString()}
      timeZone={viewer.firm.timezone}
    />
  );
}
