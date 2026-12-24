import type { Metadata } from "next";
import { ContactPage } from "@/components/site/contact/contact";
import { sitePageMetadata } from "@/components/site/site-pages";

export const ensureStatic = "navigation";

export const metadata: Metadata = sitePageMetadata("contact");

/** A letter to Spector (S15): it joins the staff's list of requests. */
export default function Page() {
  return <ContactPage />;
}
