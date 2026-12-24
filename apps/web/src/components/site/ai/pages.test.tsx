import type { ComponentType } from "react";
import { prerender } from "react-dom/static";
import { describe, expect, it, vi } from "vitest";
import { ArticlePage } from "@/components/site/blog/article-page";
import { HubPage } from "@/components/site/blog/hub-page";
import { articlesOn } from "@/components/site/blog/library";
import { OPENING_DAY } from "@/components/site/blog/releases";
import { FILTERS_FROM } from "@/components/site/blog/sections";
import { BillableHoursPage } from "@/components/site/tools/billable-hours";
import { ContractDraftingPage } from "./contract-drafting";
import { ContractReviewPage } from "./contract-review";
import { DocumentReviewPage } from "./document-review";
import { LawFirmsPage } from "./law-firms";
import { LawyersPage } from "./lawyers";
import { LegalAssistantPage } from "./legal-assistant";

const today = vi.hoisted(() => ({ day: "", early: true }));
vi.mock("@/lib/release", async (original) => ({ ...(await original<typeof import("@/lib/release")>()), release: async () => today }));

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

const draw = async (page: React.ReactNode) => new Response((await prerender(page)).prelude).text();
const linksIn = (html: string) => [...html.matchAll(/href="(\/[^"]*)"/g)].map((m) => m[1]!);

/*
 * Articles come out two a week, and one that states law waits for an attorney. These pages have to read well on every
 * one of those days: before the library opens, on its first day, partway through, at the end, and with everything out.
 */
describe.each([
  ["before any article is out", "2000-01-01"],
  ["on the library's first day", OPENING_DAY],
  ["partway through", "2027-02-18"],
  ["at the end of the schedule", "2099-01-01"],
  ["with every article out", ""],
])("%s", (_, day) => {
  it.each(PAGES)("%s", async (_, Page) => {
    Object.assign(today, { day, early: day === "" });
    const html = await draw(<Page />);
    const { has } = articlesOn(today);
    expect(linksIn(html).filter((href) => !has(href))).toEqual([]);
    expect(html.match(/<h1/g)).toHaveLength(1);
    // Whole rows of guides, never one on its own.
    const guides = html.split('aria-labelledby="guides-title"')[1]?.split("</section>")[0]!.match(/<h3/g)?.length ?? 0;
    expect(day === "" ? [6] : [0, 3, 6]).toContain(guides);
    // A heading named by a section has to be there, once.
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    for (const [, list] of html.matchAll(/aria-(?:labelledby|describedby)="([^"]+)"/g)) for (const id of list!.split(" ")) expect(ids, id).toContain(id);
  });

  it("each open list holds what's out, and a search once there's enough to search", async () => {
    Object.assign(today, { day, early: day === "" });
    const { all, has, open } = articlesOn(today);
    for (const section of open) {
      const html = await draw(<HubPage section={section} />);
      const cards = all.filter((a) => section === "blog" || a.section === section);
      expect(linksIn(html).filter((href) => !has(href)), section).toEqual([]);
      expect(cards.filter((a) => !html.includes(`href="${a.path}"`)), section).toEqual([]);
      expect([html.includes('type="search"'), html.includes('aria-label="Sections"')], section).toEqual([cards.length >= FILTERS_FROM, open.length > 1]);
    }
  });

  it("every article that's out links only to others that are", async () => {
    Object.assign(today, { day, early: day === "" });
    const { all, has } = articlesOn(today);
    // With everything out nothing can lead astray, so a handful is enough.
    for (const a of day === "" ? all.slice(0, 5) : all) {
      const html = await draw(<ArticlePage section={a.section} slug={a.slug} />);
      expect(linksIn(html).filter((href) => !has(href)), a.path).toEqual([]);
      expect(html.match(/<h1/g), a.path).toHaveLength(1);
    }
  });
});
