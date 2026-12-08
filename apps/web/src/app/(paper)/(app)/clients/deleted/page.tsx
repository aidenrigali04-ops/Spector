import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { RecordIndex } from "@/components/crm/record-index";
import { DeletedCrumbs, RecentlyDeleted, RecentlyDeletedLoadError, RecentlyDeletedSkeleton } from "@/components/crm/recently-deleted";
import { DELETED_LIMIT, listDeleted, type DeletedRecord } from "@/server/crm/deleted";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Recently deleted" };

/**
 * Recently deleted, from the Clients and Matters indexes' Actions: what the firm deleted in the last 90 days,
 * each with Restore. The frame shows at once; the list streams in.
 */
export default function RecentlyDeletedPage() {
  return (
    <RecordIndex logo={<ProductLogo product="clients" size={28} />} title="Recently deleted">
      <DeletedCrumbs />
      <p className="px-4 pt-1 text-sm text-muted md:px-6">
        Clients, people and matters deleted in the last 90 days. Restoring one brings it back as it was.
      </p>
      <Suspense fallback={<RecentlyDeletedSkeleton />}>
        <RecentlyDeletedLoader />
      </Suspense>
    </RecordIndex>
  );
}

async function RecentlyDeletedLoader() {
  let loaded: [DeletedRecord[], Awaited<ReturnType<typeof getViewer>>];
  try {
    loaded = await Promise.all([listDeleted(), getViewer()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load Recently deleted:", error);
    return <RecentlyDeletedLoadError />;
  }
  const [records, viewer] = loaded;
  return (
    <RecentlyDeleted
      records={records}
      limited={records.length === DELETED_LIMIT}
      now={new Date().toISOString()}
      timeZone={viewer.firm.timezone}
    />
  );
}
