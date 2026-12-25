import type { Metadata } from "next";
import { FamilyPage } from "@/components/site/practice/family";
import { productMetadata } from "@/components/site/product/pages";

export function generateMetadata(): Metadata {
  return productMetadata("family-law");
}

export default function Page() {
  return <FamilyPage />;
}
