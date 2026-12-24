import type { Metadata } from "next";
import { BusinessPage } from "@/components/site/practice/business";
import { productMetadata } from "@/components/site/product/pages";

export function generateMetadata(): Metadata {
  return productMetadata("business-law");
}

export default function Page() {
  return <BusinessPage />;
}
