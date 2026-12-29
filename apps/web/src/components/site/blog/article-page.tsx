import "server-only";
import { clsx } from "clsx";
import { notFound } from "next/navigation";
import Link from "next/link";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { Shell, Soft } from "../heading";
import { START_TRIAL, TRIAL_NOTE } from "../links";
import { CheckedBrief } from "../product/verify";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { SiteTheme } from "../site-theme";
import { TextLink } from "../text-link";
import { Card, Title } from "./card";
import { Contents } from "./contents";
import { Hero } from "./cover";
import { bodyToday, cardOf, documentOf, FAQ, openArticles, partsOf, questionsOf, SOURCES, TAKEAWAYS } from "./library";
import { Downloads, PAGES, Prose } from "./prose";
import { curly, longDate, PILLARS, SECTIONS, subjectHash, type Section } from "./sections";
import { articleJsonLd } from "./seo";
import "../site.css";
import "./blog.css";

/** Every article, whatever its section: the title in the sky, the answer first, then its parts. */
export async function ArticlePage({ section, slug }: { section: Section; slug: string }) {
  const articles = await openArticles();
  const a = articles.find(section, slug) ?? notFound();
  const { intro, parts } = partsOf(bodyToday(a.body, articles.has));
  const contents = parts.filter((p) => p.title !== SOURCES && p.title !== TAKEAWAYS).map(({ id, title }) => ({ id, title }));
  const hub = SECTIONS[section];
  const { ask, page, see } = PILLARS[a.pillar];
  // Two links to lists, each only once there's a list worth opening.
  const subject = `/blog${subjectHash(a.pillar)}`;
  const onSubject = articles.has(subject);
  const inHub = section !== "blog" && articles.open.includes(section);
  return (
    <KeepsEarly page>
      <SiteTheme />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: articleJsonLd(a, questionsOf(parts), inHub) }} />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-overlay)] focus:rounded-md focus:bg-paper focus:px-3 focus:py-2 focus:shadow-raise">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">
        <article aria-labelledby="page-title">
          <header className="lib-sky">
            <Hero slug={slug} />
            <Shell className="lib-sky-words">
              <nav aria-label="Breadcrumb">
                <ol>
                  <li><Link href="/blog">Blog</Link></li>
                  {inHub ? <li><Link href={hub.hub}>{hub.name}</Link></li> : null}
                  {onSubject ? <li><Link href={subject}>{a.pillar}</Link></li> : null}
                </ol>
              </nav>
              <h1 id="page-title" className={clsx(a.title.length > 74 && "lib-long")}><Title>{a.title}</Title></h1>
              <p className="lib-standfirst">{curly(a.standfirst)}</p>
              {documentOf(slug) ? <Downloads slug={slug} look="white" /> : null}
            </Shell>
          </header>
          <div className="site-body pb-10 md:pb-16">
            <Shell className="lib-columns">
              <aside className="lib-aside" aria-label="About this article">
                <div>
                  <Contents sections={contents} />
                  <p className="lib-aside-ask">
                    {ask}.{" "}
                    <Link href={PAGES[page].path}>{see}</Link>
                  </p>
                </div>
              </aside>
              <div className="lib-words">
                <p className="lib-byline">
                  By Spector. {a.updated > a.date ? "Updated" : "Published"} <time dateTime={a.updated}>{longDate(a.updated)}</time>. {a.minutes} minutes to read.
                  {a.reviewedBy ? <> Reviewed by {a.reviewedBy}, {longDate(a.reviewedAt!)}.</> : null}
                  {a.verified ? <> Prices checked <time dateTime={a.verified}>{longDate(a.verified)}</time>.</> : null}
                </p>
                <div className="lib-intro">
                  <Prose tokens={intro} slug={slug} pillar={a.pillar} />
                </div>
                {parts.map((p) => (
                  <section key={p.id} id={p.id} aria-labelledby={`${p.id}-title`} className={clsx(p.title === TAKEAWAYS && "lib-takeaways", p.title === SOURCES && "lib-sources", p.title === FAQ && "lib-faq")}>
                    <h2 id={`${p.id}-title`}>{p.title}</h2>
                    <Prose tokens={p.tokens} slug={slug} pillar={a.pillar} />
                  </section>
                ))}
                {a.legal ? <p className="lib-small">This page is general information, not legal advice. Rules differ by state and change; check the current text where you practice.</p> : null}
              </div>
            </Shell>
            <Shell className="pt-16 md:pt-24">
              <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2">
                <h2 className="text-[30px] leading-[1.12] font-medium tracking-[-0.035em] text-ink md:text-[40px]">Read next</h2>
                <p className="text-[16px]">
                  {onSubject ? <TextLink href={subject}>Everything on {a.pillar === "Legal AI" ? a.pillar : a.pillar.toLowerCase()}</TextLink> : <TextLink href="/blog">All articles</TextLink>}
                </p>
              </div>
              <ul className="mt-8 grid gap-x-7 gap-y-11 sm:grid-cols-2 lg:grid-cols-3">
                {articles.next(a).map((n) => (
                  <Card key={n.path} card={cardOf(n)} as="h3" />
                ))}
              </ul>
            </Shell>
          </div>
        </article>
        <div className="site-body lib-end">
          <ClosingCard
            titleId="end-title"
            title={<>Do the work in one place, <Soft>with the sources beside it.</Soft></>}
            lead="Clients, matters, documents, signing, deadlines and billing, and every citation checked before you file."
            note={`${TRIAL_NOTE} The brief shown is a sample.`}
            picture={<CheckedBrief />}
          >
            <Link href="/sign-up" className={siteButton("primary", "mt-8")}>
              {START_TRIAL}
            </Link>
          </ClosingCard>
        </div>
      </main>
      <SiteFooter />
    </KeepsEarly>
  );
}
