import type { Metadata } from "next";
import { PricingPage } from "@/components/site/pricing/pricing";
import { sitePageMetadata } from "@/components/site/site-pages";

export const ensureStatic = "navigation";

export function generateMetadata(): Metadata {
  return sitePageMetadata("pricing");
}

export default function Page() {
  return <PricingPage />;
}
