import type { Metadata } from "next";
import { productMetadata } from "@/components/site/product/pages";
import { SoloPage } from "@/components/site/product/solo";

export function generateMetadata(): Metadata {
  return productMetadata("solo");
}

export default function Page() {
  return <SoloPage />;
}
