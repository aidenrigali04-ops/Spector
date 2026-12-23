import type { Metadata } from "next";
import { EstatePage } from "@/components/site/practice/estate";
import { productMetadata } from "@/components/site/product/pages";

export function generateMetadata(): Metadata {
  return productMetadata("estate-planning");
}

export default function Page() {
  return <EstatePage />;
}
