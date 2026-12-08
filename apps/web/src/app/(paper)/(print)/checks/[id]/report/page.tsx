import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportScreen, reportTitle } from "@/components/report/report-screen";

/** "Report: <name>" (the layout adds the product name), read the same viewer-scoped way as the page. */
export async function generateMetadata({
  params,
}: PageProps<"/checks/[id]/report">): Promise<Metadata> {
  return { title: await reportTitle(params) };
}

/** One check's printable report, on its own page: no sidebar, so it prints clean. */
export default function ReportPage({ params }: PageProps<"/checks/[id]/report">) {
  return (
    <Suspense fallback={null}>
      <ReportScreen params={params} />
    </Suspense>
  );
}
