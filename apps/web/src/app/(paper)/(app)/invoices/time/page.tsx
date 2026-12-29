import { addDays, isDay, weekDays } from "@spector/core";
import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InvoicesError } from "@/components/billing/invoices-index";
import { TimeClosed, TimeSheet } from "@/components/billing/time-sheet";
import { BillingScroll } from "@/components/billing/billing-scroll";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { aiFeatureOn } from "@/lib/ai-features";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { timekeepersOn } from "@/server/billing/invoice";
import { seesBillingOn } from "@/server/billing/invoices";
import { hasDayTimeOn } from "@/server/billing/day";
import { hasBillingExports } from "@/server/billing/exports";
import { billingTodayOn, recordsTimeOn, setsRatesOn, takesCodesOn, timeMattersOn, workItemsOn } from "@/server/billing/time";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Time" };

/**
 * Time (M5, Slice 2a): a week of the reader's time, as QuickBooks' weekly timesheet (a row per matter, a column per
 * day), quick entry above it and each entry below. Whoever sees billing can show everyone's. The address holds
 * the week and whose.
 */
export default function TimePage({ searchParams }: PageProps<"/invoices/time">) {
  return (
    <Suspense fallback={null}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ searchParams }: Pick<PageProps<"/invoices/time">, "searchParams">) {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const nav = navFeatures(process.env);
  const sp = await searchParams;
  const asked = typeof sp.week === "string" && isDay(sp.week) ? sp.week : null;
  const everyone = sp.who === "all";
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
      const days = weekDays(asked ?? today, 1);
      const [items, matters, exportsOn, dayOn, timekeepers] = await Promise.all([
        workItemsOn(q, v.firm.id, { from: days[0]!, to: days[6]!, person: everyone && sees ? null : v.id, kind: "time" }),
        timeMattersOn(q, v.firm.id),
        hasBillingExports(q),
        hasDayTimeOn(q),
        administers ? timekeepersOn(q, v.firm.id) : Promise.resolve([]),
      ]);
      return {
        days,
        today,
        prevWeek: addDays(days[0]!, -7),
        nextWeek: addDays(days[0]!, 7),
        items: items.map((i) => ({ ...i, rateCents: Number(i.rateCents), amountCents: Number(i.amountCents) })),
        matters,
        codeMatters: await takesCodesOn(q, [...new Set([...matters.map((m) => m.id), ...items.map((i) => i.matterId)])]),
        timekeepers,
        exportsOn,
        dayOn,
        writesDay: aiFeatureOn(process.env, "invoices-time"),
        checksWords: aiFeatureOn(process.env, "invoices-narratives"),
        viewer: { id: v.id, name: v.name },
        seesBilling: sees,
        administers,
        everyone: everyone && sees,
      };
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load time:", err);
    return (
      <WithMember>
        <PageFrame title="Time" nav={nav}>
          <InvoicesError />
        </PageFrame>
      </WithMember>
    );
  }
  return (
    <WithMember>
      <PageFrame title="Time" nav={nav}>
        <BillingScroll>{loaded ? <TimeSheet {...loaded} /> : <TimeClosed />}</BillingScroll>
      </PageFrame>
    </WithMember>
  );
}
