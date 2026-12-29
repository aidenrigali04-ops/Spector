import { parseInvoiceQuery } from "@spector/core";
import type { Metadata } from "next";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InvoicesClosed, InvoicesError, InvoicesIndex } from "@/components/billing/invoices-index";
import { BillingScroll } from "@/components/billing/billing-scroll";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { aiFeatureOn } from "@/lib/ai-features";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { toSearchParams } from "@/lib/search-params";
import { awaitingApprovalOn, billableMattersOn, invoiceFilterChoicesOn, readInvoicesOn, seesBillingOn } from "@/server/billing/invoices";
import { hasBillingExports } from "@/server/billing/exports";
import { hasBillingRuns } from "@/server/billing/runs";
import { recordsTimeOn } from "@/server/billing/time";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Invoices" };

/**
 * Invoices: the firm's invoices the reader can see, by status, with what each status adds up to. The address is
 * the whole state (tab, search, filters, sort, page), so a reload or a shared link shows the same list.
 */
export default function InvoicesPage({ searchParams }: PageProps<"/invoices">) {
  return (
    <Suspense fallback={null}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ searchParams }: Pick<PageProps<"/invoices">, "searchParams">) {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const nav = navFeatures(process.env);
  const query = parseInvoiceQuery(toSearchParams(await searchParams));
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => {
      // Someone who doesn't see billing (a paralegal) opens on their own Time; staff are told it isn't theirs.
      if (!(await seesBillingOn(q, v.firm.id))) return (await recordsTimeOn(q, v.firm.id)) ? ("time" as const) : null;
      const [list, choices, matters, awaiting, runsOn, exportsOn] = await Promise.all([
        readInvoicesOn(q, v.firm.id, v.firm.timezone, query),
        invoiceFilterChoicesOn(q, v.firm.id),
        billableMattersOn(q, v.firm.id),
        awaitingApprovalOn(q, v.firm.id),
        hasBillingRuns(q),
        hasBillingExports(q),
      ]);
      return { list, choices, matters, awaiting, runsOn, exportsOn, timeZone: v.firm.timezone, wordsFor: aiFeatureOn(process.env, "invoices-draft") ? v.id : null };
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load invoices:", err);
    return (
      <WithMember>
        <PageFrame title="Invoices" nav={nav}>
          <InvoicesError />
        </PageFrame>
      </WithMember>
    );
  }
  if (loaded === "time") redirect("/invoices/time");
  return (
    <WithMember>
      <PageFrame title="Invoices" nav={nav}>
        <BillingScroll>{loaded ? <InvoicesIndex query={query} {...loaded} /> : <InvoicesClosed />}</BillingScroll>
      </PageFrame>
    </WithMember>
  );
}
