import { lastDayOfLastMonth } from "@spector/core";
import type { Metadata } from "next";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { BillClients } from "@/components/billing/bill-clients";
import { BillingScroll } from "@/components/billing/billing-scroll";
import { InvoicesClosed, InvoicesError } from "@/components/billing/invoices-index";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { seesBillingOn } from "@/server/billing/invoices";
import { hasBillingRuns, pastRunsOn, runCandidatesOn } from "@/server/billing/runs";
import { billingTodayOn } from "@/server/billing/time";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Bill clients" };

/** Bill clients (M5, Slice 5a): the firm's unbilled work up to a day, made into drafts at once, and past runs. */
export default function BillClientsPage({ searchParams }: PageProps<"/invoices/runs">) {
  return (
    <Suspense fallback={null}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

/** The day asked for in the address, when it is a real one that isn't in the future. */
function dayAsked(value: string | string[] | undefined, today: string): string | null {
  if (typeof value !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(value) || value > today) return null;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value) ? value : null;
}

async function Loader({ searchParams }: Pick<PageProps<"/invoices/runs">, "searchParams">) {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const nav = navFeatures(process.env);
  const { through: asked } = await searchParams;
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => {
      if (!(await seesBillingOn(q, v.firm.id))) return "closed" as const;
      if (!(await hasBillingRuns(q))) return "soon" as const;
      const today = await billingTodayOn(q, v.firm.id);
      const through = dayAsked(asked, today) ?? lastDayOfLastMonth(today);
      const [candidates, runs] = await Promise.all([runCandidatesOn(q, v.firm.id, through), pastRunsOn(q, v.firm.id)]);
      return { today, through, candidates, runs, timeZone: v.firm.timezone };
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load a billing run's matters:", err);
    return (
      <WithMember>
        <PageFrame title="Invoices" nav={nav}>
          <InvoicesError />
        </PageFrame>
      </WithMember>
    );
  }
  if (loaded === "soon") redirect("/invoices");
  return (
    <WithMember>
      <PageFrame title="Invoices" nav={nav}>
        <BillingScroll>{loaded === "closed" ? <InvoicesClosed /> : <BillClients {...loaded} />}</BillingScroll>
      </PageFrame>
    </WithMember>
  );
}
