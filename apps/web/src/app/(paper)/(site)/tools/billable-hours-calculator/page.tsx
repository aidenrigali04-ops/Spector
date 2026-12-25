import type { Metadata } from "next";
import { BillableHoursPage } from "@/components/site/tools/billable-hours";
import { toolMetadata } from "@/components/site/tools/tools";

export const ensureStatic = "navigation";

export function generateMetadata(): Metadata {
  return toolMetadata("billable-hours");
}

export default function Page() {
  return <BillableHoursPage />;
}
