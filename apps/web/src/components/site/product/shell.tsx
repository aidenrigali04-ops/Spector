import { clsx } from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { siteButton } from "../buttons";
import { H2, SECTION_Y, Shell, Soft } from "../heading";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { SiteTheme } from "../site-theme";
import { PRODUCT_PAGES, productJsonLd, type PageQuestion, type ProductSlug } from "./pages";
import { ScenePicture } from "./scene";
import "../site.css";
import "./product.css";
import { SITE_LINKS, START_TRIAL } from "../links";

/** What every product page shares: the bar, the footer and what search engines read. The rest is each page's own. */
export function ProductPage({ slug, questions, hero, children }: { slug: ProductSlug; questions: PageQuestion[]; hero: ReactNode; children: ReactNode }) {
  return (
    <KeepsEarly page>
      <SiteTheme />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: productJsonLd(slug, questions) }} />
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

export const H1 = "text-balance text-[44px] leading-[1.02] font-semibold tracking-[-0.04em] text-white sm:text-[60px] lg:text-[72px]";
export const HERO_LEDE = "text-pretty text-[17px] leading-7 text-white md:text-[19px] md:leading-8";
export const Turn = ({ children }: { children: ReactNode }) => <em className="font-serif font-normal tracking-[-0.02em]">{children}</em>;

/** The two things to do on a hero: start with your own, or open the same product in the sample firm. */
export function HeroActions({ sample, sampleHref, center = false, className }: { sample: string; sampleHref: string; center?: boolean; className?: string }) {
  return (
    <div className={className}>
      <div className={clsx("flex flex-wrap items-center gap-3", center && "justify-center")}>
        <Link href={SITE_LINKS.startFree} className={siteButton("white")}>
          {START_TRIAL}
        </Link>
        <Link href={sampleHref} className={siteButton("glass")}>
          {sample}
        </Link>
      </div>
    </div>
  );
}

/** Where to read next, each page by its own place. */
/** `pages` and `title` are for a page that is not itself one of the product pages. */
export function MoreOfSpector({ current, pages = PRODUCT_PAGES[current].next, title }: { current: ProductSlug; pages?: readonly ProductSlug[]; title?: ReactNode }) {
  return (
    <section aria-labelledby="more-title" className={SECTION_Y}>
      <Shell>
        <h2 id="more-title" className={H2}>
          {title ? (
            title
          ) : PRODUCT_PAGES[current].path.startsWith("/for/") ? (
            <>
              A closer look <Soft>at the parts you&rsquo;d use.</Soft>
            </>
          ) : (
            <>
              The same matter, <Soft>everywhere else.</Soft>
            </>
          )}
        </h2>
        <ul className="mt-9 grid gap-4 md:grid-cols-3">
          {pages.map((s) => (
            <li key={s}>
              <Link href={PRODUCT_PAGES[s].path} className="group block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cta">
                <span className="block aspect-[16/10] overflow-hidden rounded-lg bg-[#0a4fdc]">
                  <ScenePicture
                    name={s}
                    sizes="(max-width: 767px) 92vw, 390px"
                    className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none"
                  />
                </span>
                <span className="mt-4 block text-[19px] font-medium tracking-[-0.02em] text-ink group-hover:text-cta-ink">{PRODUCT_PAGES[s].name}</span>
                <span className="mt-1 block text-[15px] text-ink-2">{PRODUCT_PAGES[s].line}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Shell>
    </section>
  );
}
