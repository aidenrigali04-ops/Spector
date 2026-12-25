import type { Metadata } from "next";
import { productMetadata } from "@/components/site/product/pages";
import { SmallFirmsPage } from "@/components/site/product/small-firms";

export function generateMetadata(): Metadata {
  return productMetadata("small-firms");
}

export default function Page() {
  return <SmallFirmsPage />;
}
