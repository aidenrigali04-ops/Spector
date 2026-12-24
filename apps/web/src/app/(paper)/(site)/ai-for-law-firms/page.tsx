import type { Metadata } from "next";
import { LawFirmsPage } from "@/components/site/ai/law-firms";
import { aiMetadata } from "@/components/site/ai/pages";

export const ensureStatic = "navigation";

export function generateMetadata(): Metadata {
  return aiMetadata("law-firms");
}

export default function Page() {
  return <LawFirmsPage />;
}
