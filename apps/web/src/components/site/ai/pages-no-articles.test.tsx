import type { ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { BillableHoursPage } from "@/components/site/tools/billable-hours";
import { ContractDraftingPage } from "./contract-drafting";
import { ContractReviewPage } from "./contract-review";
import { DocumentReviewPage } from "./document-review";
import { LawFirmsPage } from "./law-firms";
import { LawyersPage } from "./lawyers";
import { LegalAssistantPage } from "./legal-assistant";

// As if no article were out. Any of them can be the one that isn't, so a page may link to one only after asking.
vi.mock("@/components/site/blog/library", async (original) => ({
  ...(await original<typeof import("@/components/site/blog/library")>()),
  articles: () => [],
  openSections: () => ["blog"],
  rowOf: () => [],
  articlePathExists: () => false,
}));

it.each<[string, ComponentType]>([
  ["contract review", ContractReviewPage],
  ["contract drafting", ContractDraftingPage],
  ["legal assistant", LegalAssistantPage],
  ["document review", DocumentReviewPage],
  ["AI for lawyers", LawyersPage],
  ["AI for law firms", LawFirmsPage],
  ["billable hours calculator", BillableHoursPage],
])("%s links to no article that isn't out", (_, Page) => {
  const html = renderToStaticMarkup(<Page />);
  expect(html).toMatch(/<h1/);
  expect(html.match(/href="\/(blog|compare|clauses|templates)\/[^"]*"/g) ?? []).toEqual([]);
});
