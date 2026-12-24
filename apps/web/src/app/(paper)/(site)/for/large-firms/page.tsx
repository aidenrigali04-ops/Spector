import type { Metadata } from "next";
import { productMetadata } from "@/components/site/product/pages";
import { LargeFirmsPage } from "@/components/site/product/large-firms";

export function generateMetadata(): Metadata {
  return productMetadata("large-firms");
}

export default function Page() {
  return <LargeFirmsPage />;
}
