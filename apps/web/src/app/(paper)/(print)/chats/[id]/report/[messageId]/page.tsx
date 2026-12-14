import type { Metadata } from "next";
import { Suspense } from "react";
import { DefenseReportScreen } from "@/components/defense/defense-report-screen";

export const metadata: Metadata = { title: "Defense Report" };

/** One chat answer's Defense Report, on its own page: no sidebar, so it prints clean. */
export default function DefenseReportPage({ params }: PageProps<"/chats/[id]/report/[messageId]">) {
  return (
    <Suspense fallback={null}>
      <DefenseReportScreen params={params} />
    </Suspense>
  );
}
