import type { Metadata } from "next";
import { productMetadata } from "@/components/site/product/pages";
import { MattersPage } from "@/components/site/product/matters";

export function generateMetadata(): Metadata {
  return productMetadata("matters");
}

export default function Page() {
  return <MattersPage />;
}
