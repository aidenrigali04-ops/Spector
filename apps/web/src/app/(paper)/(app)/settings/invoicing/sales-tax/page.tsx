import type { Metadata } from "next";
import { Suspense } from "react";
import { TaxRates } from "@/components/billing/tax-rates";
import { hasTaxRates, readTaxRatesOn } from "@/server/billing/tax";
import { TableSkeleton } from "../../settings-ui";
import { InvoicingHeader } from "../invoicing-header";
import { FirmList } from "../list-page";

export const metadata: Metadata = { title: "Sales tax" };

export default function SalesTaxPage() {
  return (
    <>
      <InvoicingHeader current="sales-tax" />
      <Suspense fallback={<TableSkeleton rows={2} />}>
        <FirmList read={readTaxRatesOn} has={hasTaxRates}>
          {(rates, canManage) => <TaxRates rates={rates} canManage={canManage} />}
        </FirmList>
      </Suspense>
    </>
  );
}
