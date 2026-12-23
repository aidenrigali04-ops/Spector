import type { Metadata } from "next";
import { MeetingsPage } from "@/components/site/product/meetings";
import { productMetadata } from "@/components/site/product/pages";

export function generateMetadata(): Metadata {
  return productMetadata("meetings");
}

export default function Page() {
  return <MeetingsPage />;
}
