import { parseReportPeriod } from "@spector/core/agreements";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ReportsPage, ReportsPageSkeleton } from "@/components/agreements/reports-page";
import { agreementReportOn } from "@/server/agreements/report";
import { sweepAgreements } from "@/server/agreements/run";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Reports · Agreements" };

/**
 * Agreements' reports, as PandaDoc's: of what the firm sent in a period (`?period=30d|90d|year|all`, 90 days unless
 * asked), how much was viewed and signed, how long signing took and what it was worth, by owner and by template.
 */
export default function AgreementsReportsPage({ searchParams }: PageProps<"/agreements/reports">) {
  return (
    <Suspense fallback={<ReportsPageSkeleton />}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ searchParams }: Pick<PageProps<"/agreements/reports">, "searchParams">) {
  const raw = (await searchParams).period;
  const period = parseReportPeriod(typeof raw === "string" ? raw : null);
  // What has expired counts as expired: sweep first.
  await sweepAgreements();
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => agreementReportOn(q, v, period));
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load the agreements reports:", error);
    throw error;
  }
  return <ReportsPage report={loaded} />;
}
