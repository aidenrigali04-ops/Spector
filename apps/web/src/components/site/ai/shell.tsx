import { clsx } from "clsx";
import type { ReactNode } from "react";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { Card } from "../blog/card";
import { cardOf, openArticles } from "../blog/library";
import { H2, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, TRIAL_NOTE } from "../links";
import type { PageQuestion } from "../product/pages";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { SiteTheme } from "../site-theme";
import { TextLink } from "../text-link";
import { AI_PAGES, aiJsonLd, type AiSlug } from "./pages";
import "../site.css";
import "../product/product.css";
import "./ai.css";

/** What every Legal AI page and tool shares: the bar, the footer and what search engines read. The rest is each page's own. */
export function SitePage({ jsonLd, hero, children }: { jsonLd: string; hero: ReactNode; children: ReactNode }) {
  return (
    <KeepsEarly page>
      <SiteTheme />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-overlay)] focus:rounded-md focus:bg-paper focus:px-3 focus:py-2 focus:shadow-raise">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">
        {hero}
        <div className="site-body">{children}</div>
      </main>
      <SiteFooter />
    </KeepsEarly>
  );
}
export const AiPage = ({ slug, questions, ...rest }: { slug: AiSlug; questions: PageQuestion[]; hero: ReactNode; children: ReactNode }) => <SitePage jsonLd={aiJsonLd(slug, questions)} {...rest} />;

/** What a lawyer has to know before a client's file goes in, the parts that aren't ready included. */
export function BeforeYouAttach() {
  const facts: [string, ReactNode][] = [
    ["Where the text goes", "To answer, Spector sends the passages it needs to AI model providers. To look up a case, it sends the citation to a public case-law database."],
    ["Who can open it", "People at your firm with access to the matter. Spector reads as the person asking, so an ethical wall holds in chat too."],
    ["What it isn’t used for", "We don’t use your work to train AI models."],
    [
      "What isn’t ready",
      <>
        A SOC 2 report, single sign-on, authenticator apps and passkeys, and retention rules for anything but messages. <TextLink href="/product/security#not-yet">The whole list</TextLink>
      </>,
    ],
  ];
  return (
    <section aria-labelledby="attach-title" className={SECTION_Y}>
      <Shell>
        <h2 id="attach-title" className={clsx(H2, "max-w-[17ch]")}>
          Before you attach <Soft>a client&rsquo;s file.</Soft>
        </h2>
        <dl className="mt-10 grid gap-x-12 sm:grid-cols-2 lg:grid-cols-4">
          {facts.map(([t, d]) => (
            <div key={t} className="border-t border-line-strong py-5">
              <dt className="text-[17px] font-medium tracking-[-0.02em] text-ink">{t}</dt>
              <dd className="mt-2 text-[15px] leading-[1.6] text-ink-2">{d}</dd>
            </div>
          ))}
        </dl>
      </Shell>
    </section>
  );
}

/** Words that send a reader to an article: left out while the article isn't out. */
export const WhenOut = async ({ href, children }: { href: string; children: ReactNode }) => ((await openArticles()).has(href) ? children : null);
/** A link to an article, inside a sentence that reads without it: only its words while the article isn't out. */
export const ArticleLink = async ({ href, children }: { href: string; children: ReactNode }) => ((await openArticles()).has(href) ? <TextLink href={href}>{children}</TextLink> : children);

/**
 * The six articles nearest to a page, with their covers. Until one of them is out there's no row. Until three are, the
 * rest of the row is the nearest there is, so the page's own title ("Read these before you redline") would be wrong.
 */
export function Guides({ slug, ...rest }: { slug: AiSlug; title: ReactNode; more?: { href: string; label: string } }) {
  return <GuideRow paths={AI_PAGES[slug].guides} {...rest} />;
}
export async function GuideRow({ paths, title, more }: { paths: readonly string[]; title: ReactNode; more?: { href: string; label: string } }) {
  const articles = await openArticles();
  const cards = articles.row(paths).map(cardOf);
  if (cards.length === 0) return null;
  const named = paths.filter((p) => articles.has(p)).length >= 3;
  const all = more ?? { href: SITE_LINKS.blog, label: articles.open.includes("templates") ? "All guides and templates" : "All guides" };
  return (
    <section aria-labelledby="guides-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <h2 id="guides-title" className={clsx(H2, "max-w-[18ch]")}>
            {named ? title : <>From <Soft>the blog.</Soft></>}
          </h2>
          <p className="shrink-0 text-[15px] md:pb-2">
            <TextLink href={all.href}>{all.label}</TextLink>
          </p>
        </div>
        <ul className="mt-10 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((c) => (
            <Card key={c.path} card={c} as="h3" />
          ))}
        </ul>
      </Shell>
    </section>
  );
}

/** The price, said once near the end and always the same way. */
export const PRICE_ANSWER = `The workspace is one price for everything in it. ${TRIAL_NOTE} Larger firms can ask us for their own price.`;
