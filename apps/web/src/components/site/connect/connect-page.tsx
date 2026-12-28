import { clsx } from "clsx";
import { BookOpenText, CircleAlert, History, Landmark, Quote, Scale, SearchCheck, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { FRAME, IconTile } from "../frame";
import { SECTION_Y, SampleNote, SectionHead, Shell, Soft } from "../heading";
import { HeroPage } from "../hero-page";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import { PRODUCT_PAGES } from "../product/pages";
import { H1, HERO_LEDE, MoreOfSpector, Turn } from "../product/shell";
import { FaqSection } from "../sections";
import { breadcrumbs, faqPage, jsonLd, SITE_PAGES } from "../site-pages";
import { Clouds } from "../sky";
import { ConnectSample } from "./connect-sample";
import { ConnectSetup } from "./connect-setup";
import "./connect.css";

/** The six things asked of every citation, in the order Spector asks them. */
const CHECKS: { Icon: LucideIcon; q: string; a: string }[] = [
  { Icon: SearchCheck, q: "Is the case real?", a: "Spector looks the citation up. A case no court ever decided is marked Not found, however real it sounds." },
  { Icon: Landmark, q: "Right name, court and year?", a: "The name, the court and the year in the draft are compared with the case that is printed there." },
  { Icon: BookOpenText, q: "Right page?", a: "It opens the opinion and looks for the passage on the page the draft cites." },
  { Icon: Quote, q: "Quoted word for word?", a: "Every quotation is compared with the opinion’s own words. One changed word is caught." },
  { Icon: Scale, q: "Does it support the point?", a: "It reads what the draft says the case stands for, and shows you the passage that does or doesn’t say so." },
  { Icon: History, q: "How was it treated later?", a: "It notes negative treatment it finds in later opinions. It is not a citator, so run yours too." },
];

/** A small sheet inside a card's picture. */
const SHEET = "site-lift w-full max-w-[330px] rounded-[14px] bg-paper p-4 text-left text-[13.5px] leading-[1.5] text-ink";

/** What happens to what it finds, each with what the lawyer sees. The cases are the hero sample's. */
const OUTCOMES: { q: string; a: string; alt: string; picture: ReactNode }[] = [
  {
    q: "A misquote is corrected",
    a: "Your assistant puts the opinion’s words back, and shows you the old wording beside the new.",
    alt: "The draft’s wording struck out, and the opinion’s own words in its place.",
    picture: (
      <div className={SHEET}>
        <p className="flex items-center justify-between text-[12px] text-muted">
          <span>Brown, 347 U.S. at 495</span>
          <span className="font-medium text-warn">Quote fixed</span>
        </p>
        <p className="mt-2.5 font-serif text-[15.5px] leading-[1.55]">
          &ldquo;separate <s className="text-danger">schools</s> <b className="rounded-[4px] bg-ok-soft px-1 font-normal text-ok">educational facilities</b> are inherently unequal&rdquo;
        </p>
      </div>
    ),
  },
  {
    q: "What can’t be confirmed is marked",
    a: "A case that isn’t found, or a name or page that doesn’t match, is marked as not verified, with the reason.",
    alt: "A citation marked Not found, with the reason under it.",
    picture: (
      <div className={SHEET}>
        <p className="flex items-start gap-2.5">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger-mark" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <b className="block font-medium">Varghese v. China Southern Airlines</b>
            <span className="block text-[12.5px] text-ink-2">925 F.3d 1339 (11th Cir. 2019)</span>
          </span>
          <span className="shrink-0 text-[12px] font-medium text-danger">Not found</span>
        </p>
        <p className="mt-3 border-t border-line pt-2.5 text-[12.5px] text-ink-2">No opinion matches this citation. Not verified.</p>
      </div>
    ),
  },
  {
    q: "Your argument stays yours",
    a: "Where a case doesn’t support the point, you’re told and shown the passage. Spector never rewrites the argument.",
    alt: "The passage a case was cited for, shown beside the draft’s point, with the decision left to the lawyer.",
    picture: (
      <div className={SHEET}>
        <p className="text-[12px] text-muted">The draft says Plessy was overruled in full</p>
        <p className="mt-2 border-l-2 border-[#c3cddc] pl-3 font-serif text-[14.5px] leading-[1.55] text-ink-2">The passage Spector found speaks only to public education.</p>
        <p className="mt-3 flex items-center justify-between border-t border-line pt-2.5 text-[12.5px]">
          <span className="font-medium text-warn">Doesn&rsquo;t say so</span>
          <span className="text-ink-2">Your call</span>
        </p>
      </div>
    ),
  },
];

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
      <section id="setup" aria-labelledby="setup-title" className={clsx("scroll-mt-20", SECTION_Y)}>
        <Shell>
          <SectionHead
            id="setup-title"
            label="Set up"
            title={
              <>
                Five steps. <Soft>Nothing to install.</Soft>
              </>
            }
          >
            Copy a link that is yours alone and paste it into your assistant&rsquo;s settings. This page tells you the moment your first check comes through.
          </SectionHead>
          <ConnectSetup />
        </Shell>
      </section>

      <section id="checks" aria-labelledby="checks-title" className={clsx("scroll-mt-20", SECTION_Y)}>
        <Shell>
          <SectionHead
            id="checks-title"
            label="What it checks"
            title={
              <>
                Six questions, <Soft>asked of every citation.</Soft>
              </>
            }
            more={{ href: PRODUCT_PAGES.verify.path, label: "See all six checks" }}
          >
            The same check Spector runs on a brief in its own workspace. It goes to the opinion each time and never takes the assistant&rsquo;s word for it.
          </SectionHead>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 md:mt-12 lg:grid-cols-3">
            {CHECKS.map((c, i) => (
              <li key={c.q} className="site-card rounded-[22px] p-6 md:p-7">
                <p className="flex items-center justify-between">
                  <IconTile>
                    <c.Icon />
                  </IconTile>
                  <span aria-hidden="true" className="text-[13px] font-medium text-muted">
                    {i + 1} of {CHECKS.length}
                  </span>
                </p>
                <h3 className="mt-5 text-[19px] leading-[1.25] font-medium tracking-[-0.02em] text-ink">{c.q}</h3>
                <p className="mt-2 text-[15.5px] leading-[1.6] text-pretty text-ink-2">{c.a}</p>
              </li>
            ))}
          </ol>
        </Shell>
      </section>

      <section aria-labelledby="found-title" className={SECTION_Y}>
        <Shell>
          <SectionHead
            id="found-title"
            label="What comes back"
            title={
              <>
                It fixes the quote. <Soft>It marks the rest.</Soft>
              </>
            }
          >
            Every finding comes back to your assistant with its reason, so the draft you read already shows what changed and what still needs you.
          </SectionHead>
          <ul className="mt-10 grid gap-4 md:mt-12 lg:grid-cols-3">
            {OUTCOMES.map((n) => (
              <li key={n.q} className="site-card flex min-w-0 flex-col rounded-[22px] p-[9px]">
                <div role="img" aria-label={n.alt} className="site-well grid h-[212px] place-items-center overflow-hidden rounded-[14px] px-5">
                  {n.picture}
                </div>
                <div className="px-4 pt-5 pb-5">
                  <h3 className="text-[19px] leading-[1.25] font-medium tracking-[-0.02em] text-ink">{n.q}</h3>
                  <p className="mt-2 text-[15.5px] leading-[1.6] text-pretty text-ink-2">{n.a}</p>
                </div>
              </li>
            ))}
          </ul>
          <SampleNote>Samples. Brown and Plessy are real cases. Varghese is the one a chatbot made up for a court filing in 2023.</SampleNote>
        </Shell>
      </section>

      <FaqSection
        questions={asked}
        title={
          <>
            Before you <Soft>paste it.</Soft>
          </>
        }
        lead="What Spector sees, what a check covers, and what a “Verified” does and doesn’t mean."
        prompt={{ title: "Ready to try it?", body: "Free for 7 days, no account", href: "#setup", action: "Get my free link" }}
      />

      <MoreOfSpector
        current="verify"
        pages={["verify", "docs", "security"]}
        title={
          <>
            The same check, <Soft>in its own workspace.</Soft>
          </>
        }
      />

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
