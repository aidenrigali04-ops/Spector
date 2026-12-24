import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ComponentType } from "react";
import { ContractDraftingPage } from "@/components/site/ai/contract-drafting";
import { ContractReviewPage } from "@/components/site/ai/contract-review";
import { DocumentReviewPage } from "@/components/site/ai/document-review";
import { LegalAssistantPage } from "@/components/site/ai/legal-assistant";
import { aiMetadata, FEATURES, type AiSlug } from "@/components/site/ai/pages";
import { NO_PAGE } from "@/components/site/site-pages";

/** One page for each thing Spector does that lawyers search for by name. The list is in components/site/ai/pages.ts. */
const PAGES: Partial<Record<AiSlug, ComponentType>> = {
  "contract-review": ContractReviewPage,
  "contract-drafting": ContractDraftingPage,
  "legal-assistant": LegalAssistantPage,
  "document-review": DocumentReviewPage,
};

/** Every page is built ahead, so there is no placeholder to show first. */
export const instant = false;
export const ensureStatic = "navigation";

export const generateStaticParams = () => Object.keys(FEATURES).map((slug) => ({ slug }));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = FEATURES[(await params).slug];
  return page ? aiMetadata(page) : NO_PAGE;
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const page = FEATURES[(await params).slug];
  const Body = page && PAGES[page];
  if (!Body) notFound();
  return <Body />;
}
