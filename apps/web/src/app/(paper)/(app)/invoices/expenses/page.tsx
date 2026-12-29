import { addDays } from "@spector/core";
import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ExpensesList } from "@/components/billing/expenses-list";
import { InvoicesError } from "@/components/billing/invoices-index";
import { TimeClosed } from "@/components/billing/time-sheet";
import { BillingScroll } from "@/components/billing/billing-scroll";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { hasBillingExports } from "@/server/billing/exports";
import { seesBillingOn } from "@/server/billing/invoices";
import { readExpenseTypesOn } from "@/server/billing/lists";
import { billingTodayOn, recordsTimeOn, setsRatesOn, timeMattersOn, workItemsOn } from "@/server/billing/time";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Expenses" };

/**
 * Expenses (M5, Slice 2a): costs spent on a matter (filing fees, couriers, copies), each with its receipt, the
 * reader's own or (for whoever sees billing) everyone's, over the last year.
 */
export default function ExpensesPage({ searchParams }: PageProps<"/invoices/expenses">) {
  return (
    <Suspense fallback={null}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ searchParams }: Pick<PageProps<"/invoices/expenses">, "searchParams">) {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const nav = navFeatures(process.env);
  const everyone = (await searchParams).who === "all";
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => {
      const [records, sees, administers, today] = await Promise.all([
        recordsTimeOn(q, v.firm.id),
        seesBillingOn(q, v.firm.id),
        setsRatesOn(q, v.firm.id),
        billingTodayOn(q, v.firm.id),
      ]);
      if (!records) return null;
      const [items, matters, exportsOn, types] = await Promise.all([
        workItemsOn(q, v.firm.id, { from: addDays(today, -365), to: addDays(today, 31), person: everyone && sees ? null : v.id, kind: "expense" }),
        timeMattersOn(q, v.firm.id),
        hasBillingExports(q),
        readExpenseTypesOn(q, v.firm.id),
      ]);
      return {
        today,
        items: items.map((i) => ({ ...i, rateCents: Number(i.rateCents), amountCents: Number(i.amountCents) })),
        matters,
        types,
        exportsOn,
        viewer: { id: v.id, name: v.name },
        seesBilling: sees,
        administers,
        everyone: everyone && sees,
      };
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load expenses:", err);
    return (
      <WithMember>
        <PageFrame title="Expenses" nav={nav}>
          <InvoicesError />
        </PageFrame>
      </WithMember>
    );
  }
  return (
    <WithMember>
      <PageFrame title="Expenses" nav={nav}>
        <BillingScroll>{loaded ? <ExpensesList {...loaded} /> : <TimeClosed />}</BillingScroll>
      </PageFrame>
    </WithMember>
  );
}
