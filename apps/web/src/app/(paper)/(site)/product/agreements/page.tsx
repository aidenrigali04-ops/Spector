import type { Metadata } from "next";
import { productMetadata } from "@/components/site/product/pages";
import { AgreementsPage } from "@/components/site/product/agreements";

export function generateMetadata(): Metadata {
  return productMetadata("agreements");
}

export default function Page() {
  return <AgreementsPage />;
}
