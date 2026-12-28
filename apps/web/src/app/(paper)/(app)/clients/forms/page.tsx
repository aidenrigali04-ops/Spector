import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { FormsIndex, FormsSkeleton } from "@/components/crm/forms-index";
import { EmptyState } from "@/components/ui";
import { portalDomain } from "@/lib/env";
import { firmForms } from "@/server/intake-forms";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Forms" };

/** The firm's intake forms (Phase 3). */
export default function FormsPage() {
  return (
    <Suspense fallback={<FormsSkeleton />}>
      <FormsLoader />
    </Suspense>
  );
}

async function FormsLoader() {
  let loaded: [Awaited<ReturnType<typeof firmForms>>, Awaited<ReturnType<typeof getViewer>>];
  try {
    loaded = await Promise.all([firmForms(), getViewer()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load the firm's forms:", error);
    return <EmptyState title="Couldn't load your forms">Reload the page to try again.</EmptyState>;
  }
  const [list, viewer] = loaded;
  return <FormsIndex list={list} firmId={viewer.firm.id} domain={portalDomain(process.env)} timeZone={viewer.firm.timezone} now={new Date().toISOString()} />;
}
