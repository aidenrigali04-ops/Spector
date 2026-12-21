import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { OrdersLoadError, OrdersNoMatter, OrdersSkeleton, PrepareOrder } from "@/components/calendar/amended-orders";
import { CalendarCrumbs } from "@/components/calendar/calendar-trash";
import { RecordIndex } from "@/components/crm/record-index";
import { matterOrders, type MatterOrders } from "@/server/calendar/orders";
import { calendarPreferences } from "@/server/calendar/preferences";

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
  let loaded: [MatterOrders | null, Awaited<ReturnType<typeof calendarPreferences>>];
  try {
    loaded = await Promise.all([matterOrders(matter), calendarPreferences()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Couldn't load a matter for an order", error);
    return <OrdersLoadError />;
  }
  const [data, prefs] = loaded;
  if (!data) return <OrdersNoMatter />;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: prefs.timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return <PrepareOrder data={data} today={today} />;
}
