import Link from "next/link";
import type { ComponentType } from "react";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { Shell, Soft } from "../heading";
import { CheckedBrief } from "../product/verify";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { SiteTheme } from "../site-theme";
import { CheckAiCitations } from "./check-ai-citations";
import { Contents } from "./contents";
import { Cover } from "./cover";
import { postDate, postJsonLd, type Post } from "./posts";
import "../site.css";
import "./blog.css";
import { START_TRIAL, TRIAL_NOTE } from "../links";

const WORDS: Record<string, ComponentType> = { "check-ai-citations-before-filing": CheckAiCitations };

export function PostPage({ post }: { post: Post }) {
  const Words = WORDS[post.slug]!;
  return (
    <>
      <SiteTheme />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: postJsonLd(post) }} />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-overlay)] focus:rounded-md focus:bg-paper focus:px-3 focus:py-2 focus:shadow-raise">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">
        <article aria-labelledby="page-title">
          <header className="post-sky">
            <Cover post={post} priority sizes="(max-width: 767px) 320vw, 100vw" />
            <Shell className="flex h-[60%] flex-col items-center justify-center pt-20 text-center text-white [text-shadow:0_1px_20px_rgb(6_40_140/0.5)]">
              <h1 id="page-title" className="max-w-[13ch] text-[46px] leading-[1] font-semibold tracking-[-0.045em] text-balance sm:text-[64px] lg:max-w-none lg:text-[84px]">
                {post.title}
              </h1>
              <p className="mt-5 max-w-[37rem] text-[17px] leading-[1.5] text-pretty md:text-[20px]">{post.standfirst}</p>
            </Shell>
          </header>
          <div className="site-body pb-10 md:pb-16">
            <Shell className="pt-9 md:pt-14">
              <div className="grid gap-x-12 lg:grid-cols-[190px_minmax(0,1fr)]">
                <div className="post-aside max-lg:hidden">
                  <div className="sticky top-28">
                    <Contents sections={post.sections} />
                  </div>
                </div>
                <div className="min-w-0">
                  <p className="text-[15px] text-ink-2">
                    By Spector, <time dateTime={post.date}>{postDate(post)}</time>. {post.minutes} minutes to read.{" "}
                    <Link href="/blog" className="font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-current">
                      All posts
                    </Link>
                  </p>
                  <Words />
                </div>
              </div>
            </Shell>
          </div>
        </article>
        <div className="site-body post-end">
          <ClosingCard
            titleId="end-title"
            title={
              <>
                Run the checks <Soft>on your next brief.</Soft>
              </>
            }
            lead="Bring a draft. Spector looks up each case, compares each quotation, and shows you what needs another look."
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
    </>
  );
}
