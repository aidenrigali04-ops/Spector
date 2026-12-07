import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportScreen } from "@/components/report/report-screen";

export const metadata: Metadata = { title: "Report" };

/** One check's printable report, on its own page: no sidebar, so it prints clean. */
export default function ReportPage({ params }: PageProps<"/checks/[id]/report">) {
  return (
    <Suspense fallback={null}>
      <ReportScreen params={params} />
    </Suspense>
  );
}
