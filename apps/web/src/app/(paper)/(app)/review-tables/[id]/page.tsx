import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ReviewTableGrid } from "@/components/review-tables/review-table-grid";
import { ReviewTablesError } from "@/components/review-tables/review-tables-home";
import { ViewOnlyBanner } from "@/components/crm/view-only-banner";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { aiFeatureOn } from "@/lib/ai-features";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { viewOnly } from "@/server/crm/view-only";
import { getReviewTableOn, type ReviewTable } from "@/server/review-tables/queries";
import { suggestionsOn, type ReviewSuggestion } from "@/server/review-tables/suggestions";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Review table" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One review table: its questions across the matter's documents, each cell answered by hand or from what Spector suggests. */
export default function ReviewTablePage({ params }: PageProps<"/review-tables/[id]">) {
  return (
    <Suspense fallback={null}>
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/review-tables/[id]">, "params">) {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const nav = navFeatures(process.env);
  let loaded: { table: ReviewTable | null; suggestions: ReviewSuggestion[] | null; timeZone: string };
  try {
    loaded = await asViewer(async (q, v) => ({
      table: await getReviewTableOn(q, v.firm.id, id),
      suggestions: aiFeatureOn(process.env, "tables-fill") ? await suggestionsOn(q, v.firm.id, id) : null,
      timeZone: v.firm.timezone,
    }));
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load a review table:", err);
    return (
      <WithMember>
        <PageFrame title="Review table" nav={nav}>
          <ReviewTablesError />
        </PageFrame>
      </WithMember>
    );
  }
  const { table, suggestions, timeZone } = loaded;
  // A walled table reads exactly as a missing one.
  if (!table) notFound();
  const viewed = await viewOnly("matter", table.matterId);
  return (
    <WithMember>
      <PageFrame title={table.name} nav={nav}>
        {viewed ? <ViewOnlyBanner object="matter" {...viewed} /> : null}
        <ReviewTableGrid key={table.id} table={table} timeZone={timeZone} suggestions={suggestions} viewOnly={viewed !== null} />
      </PageFrame>
    </WithMember>
  );
}
