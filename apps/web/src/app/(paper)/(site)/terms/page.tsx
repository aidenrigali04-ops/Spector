import type { Metadata } from "next";
import { TERMS } from "@/components/site/legal/documents";
import { LegalPage, legalMetadata } from "@/components/site/legal/legal-page";

export const ensureStatic = "navigation";

export function generateMetadata(): Metadata {
  return legalMetadata(TERMS);
}

export default function Page() {
  return <LegalPage doc={TERMS} />;
}
