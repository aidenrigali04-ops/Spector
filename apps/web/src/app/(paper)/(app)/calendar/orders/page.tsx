import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { AmendedOrders, OrdersCrumbs, OrdersLoadError, OrdersNoMatter, OrdersSkeleton } from "@/components/calendar/amended-orders";
import { RecordIndex } from "@/components/crm/record-index";
import { matterOrders, type MatterOrders } from "@/server/calendar/orders";
import { calendarPreferences } from "@/server/calendar/preferences";

export const metadata: Metadata = { title: "Amended orders" };

/** A matter's amended scheduling orders (Slice 7b): `?matter=<id>`. Those waiting for approval first, then the history. */
export default function AmendedOrdersPage({ searchParams }: PageProps<"/calendar/orders">) {
  return (
    <RecordIndex logo={<ProductLogo product="calendar" size={28} />} title="Amended orders">
      <OrdersCrumbs />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Suspense fallback={<OrdersSkeleton />}>
          <OrdersLoader searchParams={searchParams} />
        </Suspense>
      </div>
    </RecordIndex>
  );
}

async function OrdersLoader({ searchParams }: Pick<PageProps<"/calendar/orders">, "searchParams">) {
  const { matter } = await searchParams;
  if (typeof matter !== "string" || !/^[0-9a-f-]{36}$/i.test(matter)) return <OrdersNoMatter />;
  let loaded: [MatterOrders | null, Awaited<ReturnType<typeof calendarPreferences>>];
  try {
    loaded = await Promise.all([matterOrders(matter), calendarPreferences()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Couldn't load a matter's orders", error);
    return <OrdersLoadError />;
  }
  const [data, prefs] = loaded;
  if (!data) return <OrdersNoMatter />;
  return <AmendedOrders data={data} now={new Date().toISOString()} timeZone={prefs.timeZone} />;
}
