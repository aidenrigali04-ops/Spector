import type { Metadata } from "next";
import { Suspense } from "react";
import { FlatFees } from "@/components/billing/billing-lists";
import { readFlatFeesOn } from "@/server/billing/lists";
import { TableSkeleton } from "../../settings-ui";
import { InvoicingHeader } from "../invoicing-header";
import { FirmList } from "../list-page";

export const metadata: Metadata = { title: "Flat fees" };

export default function FlatFeesPage() {
  return (
    <>
      <InvoicingHeader current="flat-fees" />
      <Suspense fallback={<TableSkeleton rows={3} />}>
        <FirmList read={readFlatFeesOn}>{(fees, canManage) => <FlatFees fees={fees} canManage={canManage} />}</FirmList>
      </Suspense>
    </>
  );
}
