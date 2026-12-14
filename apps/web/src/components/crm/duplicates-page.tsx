import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { DuplicatesCrumbs, DuplicatesList, DuplicatesSkeleton } from "@/components/crm/duplicates";
import { RecordIndex } from "@/components/crm/record-index";
import { EmptyState } from "@/components/ui";
import { duplicatePairs, PAIR_LIMIT, type DuplicatePair, type MergeObject } from "@/server/crm/merge";
import { getViewer } from "@/server/viewer";

/**
 * Manage duplicates (Task 33): the firm's suggested pairs of clients or people. The frame shows at once; the
 * pairs stream in.
 */
export function DuplicatesPage({ object }: { object: MergeObject }) {
  return (
    <RecordIndex logo={<ProductLogo product="clients" size={28} />} title="Manage duplicates">
      <DuplicatesCrumbs object={object} />
      <p className="px-4 pt-1 text-sm text-muted md:px-6">
        {object === "client" ? "Clients" : "People"} that may be the same, from the records you can see. Review a pair to merge it, or mark it as
        not duplicates.
      </p>
      <Suspense fallback={<DuplicatesSkeleton />}>
        <DuplicatesLoader object={object} />
      </Suspense>
    </RecordIndex>
  );
}

async function DuplicatesLoader({ object }: { object: MergeObject }) {
  let loaded: [DuplicatePair[], Awaited<ReturnType<typeof getViewer>>];
  try {
    loaded = await Promise.all([duplicatePairs(object), getViewer()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load duplicates:", error);
    return <EmptyState title="Couldn't load duplicates">The list of duplicates didn&apos;t load. Reload the page to try again.</EmptyState>;
  }
  const [pairs, viewer] = loaded;
  return <DuplicatesList object={object} pairs={pairs} limited={pairs.length === PAIR_LIMIT} timeZone={viewer.firm.timezone} />;
}
