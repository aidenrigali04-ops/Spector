import type { Metadata } from "next";
import { sitePageMetadata } from "@/components/site/site-pages";
import { LibraryPage } from "@/components/site/templates/library-page";

export const ensureStatic = "navigation";

export const metadata: Metadata = sitePageMetadata("templates");

/** Every legal template, to search or look up by kind (S18). */
export default function Page() {
  return <LibraryPage />;
}
