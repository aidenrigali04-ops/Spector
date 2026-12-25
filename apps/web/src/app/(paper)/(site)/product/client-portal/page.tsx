import type { Metadata } from "next";
import { productMetadata } from "@/components/site/product/pages";
import { PortalPage } from "@/components/site/product/portal";

export function generateMetadata(): Metadata {
  return productMetadata("portal");
}

export default function Page() {
  return <PortalPage />;
}
