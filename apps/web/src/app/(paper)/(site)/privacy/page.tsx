import type { Metadata } from "next";
import { PRIVACY } from "@/components/site/legal/documents";
import { LegalPage, legalMetadata } from "@/components/site/legal/legal-page";

export const ensureStatic = "navigation";

export function generateMetadata(): Metadata {
  return legalMetadata(PRIVACY);
}

export default function Page() {
  return <LegalPage doc={PRIVACY} />;
}
