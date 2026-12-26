import type { Metadata } from "next";
import { Suspense } from "react";
import { RecordSearch, RecordSearchSkeleton } from "@/components/records/record-search";
import { firmContext } from "@/lib/firm";

export const metadata: Metadata = { title: "Search records" };

/**
 * Every matter's records, searched by what their pages say (Firm setup slice 5). The words stay in the page: they're
 * at the end of its address, which a browser never sends, and go to the server in a request's body.
 */
export default function RecordSearchPage() {
  return (
    <Suspense fallback={<RecordSearchSkeleton />}>
      <ForMembers />
    </Suspense>
  );
}

/** A visitor goes to sign in. */
async function ForMembers() {
  await firmContext();
  return <RecordSearch />;
}
