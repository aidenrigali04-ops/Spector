import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ReviewTablesError, ReviewTablesHome } from "@/components/review-tables/review-tables-home";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { viewedAmong } from "@/server/crm/view-only";
import { listReviewTablesOn, mattersForTablesOn } from "@/server/review-tables/queries";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Review tables" };

/** Review tables: the firm's tables the reader can see, and a way to make one on a matter. */
export default function ReviewTablesPage() {
  return (
    <Suspense fallback={null}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const nav = navFeatures(process.env);
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => {
      const [tables, matters] = await Promise.all([listReviewTablesOn(q, v.firm.id), mattersForTablesOn(q, v.firm.id)]);
      return { tables, matters, timeZone: v.firm.timezone };
    });
    // A table isn't made on a matter they can only look at.
    const viewed = await viewedAmong("matter", loaded.matters.map((m) => m.id));
    loaded.matters = loaded.matters.filter((m) => !viewed.has(m.id));
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load review tables:", err);
    loaded = null;
  }
  return (
    <WithMember>
      <PageFrame title="Review tables" nav={nav}>
        {loaded ? <ReviewTablesHome {...loaded} /> : <ReviewTablesError />}
      </PageFrame>
    </WithMember>
  );
}
