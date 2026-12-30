import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { OrdersLoadError, OrdersNoMatter, OrdersSkeleton, PrepareOrder } from "@/components/calendar/amended-orders";
import { CalendarCrumbs } from "@/components/calendar/calendar-trash";
import { RecordIndex } from "@/components/crm/record-index";
import { aiFeatureOn } from "@/lib/ai-features";
import { matterDocumentsOn, type MatterDocument } from "@/server/calendar/order-dates";
import { matterOrders, type MatterOrders } from "@/server/calendar/orders";
import { calendarPreferences } from "@/server/calendar/preferences";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Prepare an amended order" };

/** Prepares an amended scheduling order on a matter (Slice 7b): `?matter=<id>`. Nothing moves until it's approved. */
export default function PrepareOrderPage({ searchParams }: PageProps<"/calendar/orders/new">) {
  return (
    <RecordIndex logo={<ProductLogo product="calendar" size={28} />} title="Prepare an amended order">
      <CalendarCrumbs here="Prepare an amended order" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Suspense fallback={<OrdersSkeleton />}>
          <PrepareLoader searchParams={searchParams} />
        </Suspense>
      </div>
    </RecordIndex>
  );
}

async function PrepareLoader({ searchParams }: Pick<PageProps<"/calendar/orders/new">, "searchParams">) {
  const { matter } = await searchParams;
  if (typeof matter !== "string" || !/^[0-9a-f-]{36}$/i.test(matter)) return <OrdersNoMatter />;
  let loaded: [MatterOrders | null, Awaited<ReturnType<typeof calendarPreferences>>, MatterDocument[] | null];
  try {
    loaded = await Promise.all([
      matterOrders(matter),
      calendarPreferences(),
      // Its dates are read out of a document only where Spector may be asked.
      aiFeatureOn(process.env, "calendar-dates") ? asViewer((q, viewer) => matterDocumentsOn(q, viewer.firm.id, matter)) : Promise.resolve(null),
    ]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Couldn't load a matter for an order", error);
    return <OrdersLoadError />;
  }
  const [data, prefs, documents] = loaded;
  if (!data) return <OrdersNoMatter />;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: prefs.timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return <PrepareOrder data={data} today={today} documents={documents} />;
}
