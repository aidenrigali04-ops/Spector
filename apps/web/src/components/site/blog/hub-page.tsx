import "server-only";
import { notFound } from "next/navigation";
import { SitePage } from "@/components/directory/site-page";
import { Shell, Soft } from "../heading";
import { cardOf, openArticles } from "./library";
import { LibraryBrowser } from "./library-browser";
import { SECTIONS, type Section } from "./sections";
import { hubJsonLd } from "./seo";

/** The blog lists the whole library; the other hubs list their own section, once something in it is out. */
export async function HubPage({ section }: { section: Section }) {
  const articles = await openArticles();
  if (!articles.open.includes(section)) notFound();
  const cards = (section === "blog" ? articles.all : articles.in(section)).map(cardOf);
  const { title, lead } = SECTIONS[section];
  return (
    <SitePage>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: hubJsonLd(section, cards) }} />
      <Shell className="pt-12 pb-24 md:pt-16 md:pb-32">
        <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h1 className="max-w-[17ch] text-[44px] leading-[1.02] font-medium tracking-[-0.045em] text-balance text-ink md:text-[68px]">
            {title[0]} <Soft>{title[1]}</Soft>
          </h1>
          <p className="max-w-[38ch] text-[17px] leading-[1.6] text-ink-2 lg:pb-2">{lead}</p>
        </header>
        <LibraryBrowser cards={cards} section={section} open={articles.open} />
      </Shell>
    </SitePage>
  );
}
