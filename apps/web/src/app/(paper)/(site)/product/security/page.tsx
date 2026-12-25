import type { Metadata } from "next";
import { productMetadata } from "@/components/site/product/pages";
import { SecurityPage } from "@/components/site/product/security";

export function generateMetadata(): Metadata {
  return productMetadata("security");
}

export default function Page() {
  return <SecurityPage />;
}
