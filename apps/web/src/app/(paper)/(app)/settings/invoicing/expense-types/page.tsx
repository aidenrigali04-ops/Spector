import type { Metadata } from "next";
import { Suspense } from "react";
import { ExpenseTypes } from "@/components/billing/billing-lists";
import { readExpenseTypesOn } from "@/server/billing/lists";
import { TableSkeleton } from "../../settings-ui";
import { InvoicingHeader } from "../invoicing-header";
import { FirmList } from "../list-page";

export const metadata: Metadata = { title: "Expense types" };

export default function ExpenseTypesPage() {
  return (
    <>
      <InvoicingHeader current="expense-types" />
      <Suspense fallback={<TableSkeleton rows={7} />}>
        <FirmList read={readExpenseTypesOn}>{(types, canManage) => <ExpenseTypes types={types.filter((t) => !t.removed)} canManage={canManage} />}</FirmList>
      </Suspense>
    </>
  );
}
