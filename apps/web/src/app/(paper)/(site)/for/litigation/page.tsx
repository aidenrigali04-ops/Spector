import type { Metadata } from "next";
import { LitigationPage } from "@/components/site/practice/litigation";
import { productMetadata } from "@/components/site/product/pages";

export function generateMetadata(): Metadata {
  return productMetadata("litigation");
}

export default function Page() {
  return <LitigationPage />;
}
