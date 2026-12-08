import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { RecordIndex } from "@/components/crm/record-index";
import {
  DocsTrash,
  DocsTrashCrumbs,
  DocsTrashLoadError,
  DocsTrashSkeleton,
} from "@/components/docs/docs-trash";
import { listTrash, TRASH_LIMIT, type TrashDoc } from "@/server/docs/queries";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Trash" };

/** Docs' trash, from the home: what the firm removed in the last 30 days, each with Restore. The frame shows at once. */
export default function DocsTrashPage() {
  return (
    <RecordIndex logo={<ProductLogo product="docs" size={28} />} title="Trash">
      <DocsTrashCrumbs />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="px-4 pt-1 text-sm text-muted md:px-6">
          Documents removed in the last 30 days. Restoring one puts it back where it was filed;
          after 30 days it&apos;s gone for good.
        </p>
        <Suspense fallback={<DocsTrashSkeleton />}>
          <DocsTrashLoader />
        </Suspense>
      </div>
    </RecordIndex>
  );
}

async function DocsTrashLoader() {
  let loaded: [TrashDoc[], Awaited<ReturnType<typeof getViewer>>];
  try {
    loaded = await Promise.all([listTrash(), getViewer()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load the Docs trash:", error);
    return <DocsTrashLoadError />;
  }
  const [docs, viewer] = loaded;
  return (
    <DocsTrash
      docs={docs}
      limited={docs.length === TRASH_LIMIT}
      now={new Date().toISOString()}
      timeZone={viewer.firm.timezone}
    />
  );
}
