import type { ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { articlePathExists } from "@/components/site/blog/library";
import { BillableHoursPage } from "@/components/site/tools/billable-hours";
import { ContractDraftingPage } from "./contract-drafting";
import { ContractReviewPage } from "./contract-review";
import { DocumentReviewPage } from "./document-review";
import { LawFirmsPage } from "./law-firms";
import { LawyersPage } from "./lawyers";
import { LegalAssistantPage } from "./legal-assistant";

const PAGES: [string, ComponentType][] = [
  ["contract review", ContractReviewPage],
  ["contract drafting", ContractDraftingPage],
  ["legal assistant", LegalAssistantPage],
  ["document review", DocumentReviewPage],
  ["AI for lawyers", LawyersPage],
  ["AI for law firms", LawFirmsPage],
  ["billable hours calculator", BillableHoursPage],
];

// The first page drawn reads the whole library, which takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

/*
 * On the real address, an article about the law is hidden until an attorney has read it. These pages have to read well
 * on both days: with every article out, and with only the ones that never needed one.
 */
describe.each([
  ["with every article out", ""],
  ["while articles about the law wait for an attorney", "https://www.a-real-address.com"],
])("%s", (_, address) => {
  beforeEach(() => void vi.stubEnv("SPECTOR_SITE_URL", address));
  afterEach(() => void vi.unstubAllEnvs());

  it.each(PAGES)("%s", (_, Page) => {
    const html = renderToStaticMarkup(<Page />);
    const links = [...html.matchAll(/href="(\/[^"]*)"/g)].map((m) => m[1]!);
    expect(links.filter((href) => !articlePathExists(href))).toEqual([]);
    expect(html.match(/<h1/g)).toHaveLength(1);
    // Whole rows of guides, never one on its own.
    const guides = html.split('aria-labelledby="guides-title"')[1]!.split("</section>")[0]!.match(/<h3/g)!;
    expect(guides.length).toBe(address ? (guides.length > 3 ? 6 : 3) : 6);
    // A heading named by a section has to be there, once.
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    for (const [, list] of html.matchAll(/aria-(?:labelledby|describedby)="([^"]+)"/g)) for (const id of list!.split(" ")) expect(ids, id).toContain(id);
  });
});
