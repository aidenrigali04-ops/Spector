import { parseOverviewPeriod } from "@spector/core";
import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { BillingOverview } from "@/components/billing/billing-overview";
import { BillingScroll } from "@/components/billing/billing-scroll";
import { InvoicesClosed, InvoicesError } from "@/components/billing/invoices-index";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { seesBillingOn } from "@/server/billing/invoices";
import { readOverviewOn } from "@/server/billing/overview";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Billing overview" };

/** The billing Overview (M5, Slice 5b): the firm's money at a glance, of the matters the reader can open. */
export default function OverviewPage({ searchParams }: PageProps<"/invoices/overview">) {
  return (
    <Suspense fallback={null}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ searchParams }: Pick<PageProps<"/invoices/overview">, "searchParams">) {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const nav = navFeatures(process.env);
  const period = parseOverviewPeriod((await searchParams).period);
  let overview;
  try {
    overview = await asViewer(async (q, v) => ((await seesBillingOn(q, v.firm.id)) ? readOverviewOn(q, v.firm.id, period) : null));
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load the billing overview:", err);
    return (
      <WithMember>
        <PageFrame title="Overview" nav={nav}>
          <InvoicesError />
        </PageFrame>
      </WithMember>
    );
  }
  return (
    <WithMember>
      <PageFrame title="Overview" nav={nav}>
        <BillingScroll>{overview ? <BillingOverview overview={overview} period={period} /> : <InvoicesClosed />}</BillingScroll>
      </PageFrame>
    </WithMember>
  );
}
