import type { Metadata } from "next";
import { LawyersPage } from "@/components/site/ai/lawyers";
import { aiMetadata } from "@/components/site/ai/pages";

export function generateMetadata(): Metadata {
  return aiMetadata("lawyers");
}

export default function Page() {
  return <LawyersPage />;
}
