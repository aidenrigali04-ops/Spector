import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { FRAME } from "../frame";
import { H2, LEDE, SECTION_Y, SampleNote, Shell, Soft } from "../heading";
import { HeroPage } from "../hero-page";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import { H1, HERO_LEDE, Turn } from "../product/shell";
import { breadcrumbs, faqPage, jsonLd, SITE_PAGES } from "../site-pages";
import { Clouds } from "../sky";
import { ConnectSample } from "./connect-sample";
import { ConnectSetup } from "./connect-setup";
import "./connect.css";

/** The six things asked of every citation, in the order Spector asks them. */
const CHECKS = [
  { q: "Is the case real?", a: "Spector looks the citation up. A case no court ever decided is marked Not found, however real it sounds." },
  { q: "Right name, court and year?", a: "The name, the court and the year in the draft are compared with the case that is printed there." },
  { q: "Right page?", a: "It opens the opinion and looks for the passage on the page the draft cites." },
  { q: "Quoted word for word?", a: "Every quotation is compared with the opinion’s own words. One changed word is caught." },
  { q: "Does it support the point?", a: "It reads what the draft says the case stands for, and shows you the passage that does or doesn’t say so." },
  { q: "How was it treated later?", a: "It notes negative treatment it finds in later opinions. It is not a citator, so run yours too." },
] as const;

/** What happens to what it finds. */
const OUTCOMES = [
  { q: "A misquote is corrected", a: "Your assistant puts the opinion’s words back, and shows you the old wording beside the new." },
  { q: "What can’t be confirmed is marked", a: "A case that isn’t found, or a name or page that doesn’t match, is marked as not verified, with the reason." },
  { q: "Your argument stays yours", a: "Where a case doesn’t support the point, you’re told and shown the passage. Spector never rewrites the argument." },
] as const;

/** Also the questions search engines are given. */
const questions = (keptDays: number, dailyChecks: number) => [
  {
    q: "What does Spector see and keep?",
    a: `Only the text your assistant sends to be checked. It is kept for ${keptDays} days so you can read the result again, then deleted. It is never used to train a model.`,
  },
  {
    q: "Does it check every reply by itself?",
    a: "Your assistant checks when you ask it to. Add the one line in step 5 to its custom instructions, and it checks legal drafts without your asking.",
  },
  {
    q: "Which assistants does it work with?",
    a: "ChatGPT, Claude and Cursor. ChatGPT accepts added connectors on its Business, Enterprise and Edu plans.",
  },
  {
    q: "How long does a check take?",
    a: "From a few seconds to a few minutes, depending on how many cases it has to open. When a long draft is still being checked, your assistant collects the result once it’s ready.",
  },
  {
    q: "What does the free week include?",
    a: `Your own link, good for 7 days and ${dailyChecks} checks a day, with no account. After that, sign in to keep Spector in your assistant.`,
  },
  {
    q: "Is “Verified” the same as good law?",
    a: "No. It means the case is real and says what the draft quotes. Spector is not a citator: run the case through yours before you file.",
  },
  {
    q: "Is this an MCP connector?",
    a: "Yes. Your link is a standard MCP connector address, so it also works in other assistants that accept one.",
  },
];

/*
 * /connect: where lawyers are sent to add Spector to the assistant they already use. The hero shows what they'll see
 * in it, then the setup itself, what each citation is asked, what happens to what's found, and what a yes means.
 */
export function ConnectPage({ keptDays, dailyChecks }: { /** Days a check is kept (`retentionDays`). */ keptDays: number; /** Checks a free link may run in a day. */ dailyChecks: number }) {
  const { name, path } = SITE_PAGES.connect;
  const asked = questions(keptDays, dailyChecks);
  return (
    <HeroPage
      samples={false}
      data={jsonLd([breadcrumbs([name, path]), faqPage(asked)])}
      hero={
        <section aria-labelledby="page-title" className="cloud-hero connect-hero">
          <Clouds name="pricing" className="cloud-sky" />
          <Shell className="pt-32 md:pt-36">
            <div className="mx-auto flex max-w-[900px] flex-col items-center text-center [text-shadow:0_1px_18px_rgb(6_40_150/0.45)]">
              <h1 id="page-title" className={H1}>
                Spector checks what your AI assistant <Turn>writes</Turn>
              </h1>
              <p className={clsx(HERO_LEDE, "mt-6 max-w-[36rem]")}>
                Add Spector to ChatGPT, Claude or Cursor. It opens every case your assistant cites, fixes the quote that&rsquo;s off, and marks what it can&rsquo;t confirm.
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <a href="#setup" className={siteButton("white")}>
                  Get my free link
                </a>
                <a href="#checks" className={siteButton("glass")}>
                  See what it checks
                </a>
              </div>
              <p className="mt-4 text-[14.5px] text-white">Free for 7 days. No account, nothing to install.</p>
            </div>
            <div className={clsx(FRAME, "connect-window mx-auto mt-12 max-w-[860px] md:mt-14")}>
              <div className="flex h-11 items-center justify-between gap-3 border-b border-line px-4 text-[13px]">
                <span className="truncate font-medium text-ink">Your assistant</span>
                <span className="shrink-0 text-muted">A sample</span>
              </div>
              <ConnectSample />
            </div>
          </Shell>
          <Clouds name="pricing-front" className="cloud-bank" />
        </section>
      }
    >
      <section id="setup" aria-labelledby="setup-title" className={clsx("scroll-mt-16", SECTION_Y)}>
        <Shell>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
            <h2 id="setup-title" className={clsx(H2, "max-w-[16ch]")}>
              Five steps. <Soft>Nothing to install.</Soft>
            </h2>
            <p className={clsx(LEDE, "max-w-[42ch] lg:pb-1")}>Copy a link that is yours alone and paste it into your assistant&rsquo;s settings. This page tells you the moment your first check comes through.</p>
          </div>
          <ConnectSetup />
        </Shell>
      </section>

      <section id="checks" aria-labelledby="checks-title" className={clsx("scroll-mt-16", SECTION_Y)}>
        <Shell>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
            <h2 id="checks-title" className={clsx(H2, "max-w-[17ch]")}>
              Six questions, <Soft>asked of every citation.</Soft>
            </h2>
            <p className={clsx(LEDE, "max-w-[42ch] lg:pb-1")}>The same check Spector runs on a brief in its own workspace. It goes to the opinion each time and never takes the assistant&rsquo;s word for it.</p>
          </div>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 md:mt-12 lg:grid-cols-3">
            {CHECKS.map((c, i) => (
              <li key={c.q} className="site-lift rounded-[18px] bg-paper p-6 md:p-7">
                <span aria-hidden="true" className="grid size-7 place-items-center rounded-full bg-cta-soft text-[13px] font-semibold text-cta-ink">
                  {i + 1}
                </span>
                <h3 className="mt-4 text-[19px] leading-[1.25] font-medium tracking-[-0.02em] text-ink">{c.q}</h3>
                <p className="mt-2 text-[15.5px] leading-[1.6] text-pretty text-ink-2">{c.a}</p>
              </li>
            ))}
          </ol>
        </Shell>
      </section>

      <section aria-labelledby="found-title" className={SECTION_Y}>
        <Shell>
          <h2 id="found-title" className={clsx(H2, "max-w-[18ch]")}>
            It fixes the quote. <Soft>It marks the rest.</Soft>
          </h2>
          <dl className="mt-9 border-t border-line-strong md:mt-12">
            {OUTCOMES.map((n) => (
              <div key={n.q} className="grid gap-x-12 gap-y-2 border-b border-line-strong py-7 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:py-8">
                <dt className="text-[22px] leading-[1.25] font-medium tracking-[-0.028em] text-ink md:text-[26px]">{n.q}</dt>
                <dd className="max-w-[60ch] text-[16px] leading-[1.65] text-ink-2">{n.a}</dd>
              </div>
            ))}
          </dl>
        </Shell>
      </section>

      <section id="questions" aria-labelledby="questions-title" className={clsx("scroll-mt-16", SECTION_Y)}>
        <Shell>
          <h2 id="questions-title" className={clsx(H2, "max-w-[18ch]")}>
            Before you <Soft>paste it.</Soft>
          </h2>
          <dl className="mt-10 grid gap-x-14 gap-y-9 border-t border-line-strong pt-9 md:grid-cols-2 lg:grid-cols-3 lg:gap-y-11">
            {asked.map(({ q, a }) => (
              <div key={q}>
                <dt className="text-[17.5px] leading-6 font-semibold tracking-[-0.012em] text-pretty text-ink">{q}</dt>
                <dd className="mt-2 text-[16px] leading-[1.6] text-pretty text-ink-2">{a}</dd>
              </div>
            ))}
          </dl>
          <SampleNote className="mt-10">
            In the sample above, Brown and Plessy are real cases. Varghese is the one a chatbot made up for a court filing in 2023.
          </SampleNote>
        </Shell>
      </section>

      <ClosingCard
        titleId="closing-title"
        title={
          <>
            Check the next thing <Soft>your assistant writes.</Soft>
          </>
        }
        lead="Start with the free link. When you want every brief, document and deadline checked in one place, Spector’s own workspace does the rest."
        note={TRIAL_NOTE}
        picture={<ConnectSample compact />}
      >
        <div className="mt-7 flex flex-wrap gap-3">
          <a href="#setup" className={siteButton("primary")}>
            Get my free link
          </a>
          <Link href={SITE_LINKS.startFree} className={siteButton("secondary")}>
            {START_TRIAL}
          </Link>
        </div>
      </ClosingCard>
    </HeroPage>
  );
}
