import type { Metadata } from "next";
import { productMetadata } from "@/components/site/product/pages";
import { CalendarPage } from "@/components/site/product/calendar";

export function generateMetadata(): Metadata {
  return productMetadata("calendar");
}

export default function Page() {
  return <CalendarPage />;
}
