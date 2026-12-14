import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ClausesPage, ClausesPageSkeleton } from "@/components/agreements/clauses-page";
import { listClausesOn } from "@/server/agreements/library";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Clauses · Agreements" };

/** The clause library: the firm's reusable passages and Spector's starters, as PandaDoc's content library. */
export default function AgreementClausesPage() {
  return (
    <Suspense fallback={<ClausesPageSkeleton />}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => ({ clauses: await listClausesOn(q, v, { limit: 500 }), timeZone: v.firm.timezone }));
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load the clause library:", error);
    throw error;
  }
  return <ClausesPage clauses={loaded.clauses} timeZone={loaded.timeZone} />;
}
