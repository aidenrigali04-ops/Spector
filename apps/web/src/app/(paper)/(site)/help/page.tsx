import type { Metadata } from "next";
import { HelpPage } from "@/components/site/help/help-page";
import { sitePageMetadata } from "@/components/site/site-pages";

export const ensureStatic = "navigation";

export const metadata: Metadata = sitePageMetadata("help");

/** How to do anything in Spector, answered on its own screens (S22). */
export default function Page() {
  return <HelpPage />;
}
