import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InvoicesError } from "@/components/billing/invoices-index";
import { RatesBoard } from "@/components/billing/rates-board";
import { TimeClosed } from "@/components/billing/time-sheet";
import { BillingScroll } from "@/components/billing/billing-scroll";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { timekeepersOn } from "@/server/billing/invoice";
import { seesBillingOn } from "@/server/billing/invoices";
import { billingTodayOn, rateClientsOn, ratesOn, recordsTimeOn, setsRatesOn, timeMattersOn } from "@/server/billing/time";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Rates" };

/**
 * Rates (M5, Slice 2a): each timekeeper's hourly rate, a client's or a matter's rate where one is agreed, and when
 * each takes effect. Whoever sees billing reads them; admins set them. A time entry keeps the rate it was made at.
 */
export default function RatesPage() {
  return (
    <Suspense fallback={null}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const nav = navFeatures(process.env);
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => {
      const [sees, records, administers, today] = await Promise.all([
        seesBillingOn(q, v.firm.id),
        recordsTimeOn(q, v.firm.id),
        setsRatesOn(q, v.firm.id),
        billingTodayOn(q, v.firm.id),
      ]);
      if (!sees && !records) return null;
      const [rates, timekeepers, clients, matters] = await Promise.all([
        ratesOn(q, v.firm.id),
        administers ? timekeepersOn(q, v.firm.id) : Promise.resolve([]),
        administers ? rateClientsOn(q, v.firm.id) : Promise.resolve([]),
        administers ? timeMattersOn(q, v.firm.id) : Promise.resolve([]),
      ]);
      return { today, rates: rates.map((r) => ({ ...r, rateCents: Number(r.rateCents) })), timekeepers, clients, matters, seesBilling: sees, administers };
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load rates:", err);
    return (
      <WithMember>
        <PageFrame title="Rates" nav={nav}>
          <InvoicesError />
        </PageFrame>
      </WithMember>
    );
  }
  return (
    <WithMember>
      <PageFrame title="Rates" nav={nav}>
        <BillingScroll>{loaded ? <RatesBoard {...loaded} /> : <TimeClosed />}</BillingScroll>
      </PageFrame>
    </WithMember>
  );
}
