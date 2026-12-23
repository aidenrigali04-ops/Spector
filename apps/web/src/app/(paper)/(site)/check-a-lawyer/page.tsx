import type { Metadata } from "next";
import { CheckPage } from "@/components/site/check/check";
import { sitePageMetadata } from "@/components/site/site-pages";

export const ensureStatic = "navigation";

export const metadata: Metadata = sitePageMetadata("check");

/** Any state's official lawyer record, what it says in plain words, and how Spector checks a lawyer against it (S16). */
export default function Page() {
  return <CheckPage />;
}
