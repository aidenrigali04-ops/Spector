import type { Metadata } from "next";
import { PropertyPage } from "@/components/site/practice/property";
import { productMetadata } from "@/components/site/product/pages";

export function generateMetadata(): Metadata {
  return productMetadata("real-estate");
}

export default function Page() {
  return <PropertyPage />;
}
