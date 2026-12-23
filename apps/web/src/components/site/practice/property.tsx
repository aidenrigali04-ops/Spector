import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import type { PageQuestion } from "../product/pages";
import { H1, HERO_LEDE, MoreOfSpector, ProductPage, Turn } from "../product/shell";
import { FaqSection } from "../sections";
import { Clouds } from "../sky";
import { TEMPLATES } from "../templates/catalog";
import { Building } from "./building";
import { ClosingKey } from "./closing-key";
import { DeedCheck } from "./deed-check";
import { ALot, LandHero } from "./land-hero";
import { AS_DEEDED, deed } from "./lot";
import "./property.css";

const QUESTIONS: PageQuestion[] = [
  {
    q: "If a description closes, is it right?",
    a: "It means the lines agree with each other, with a curve taken as the straight line across it. Whether they match the ground is a question for a surveyor, and whether they match the last deed is one for you.",
  },
  {
    q: "What do I do with a deed that doesn’t close?",
    a: "Compare it with the deed before it and with any survey. A copying mistake is often in one line, and the check points to each line that would explain the gap. Trying a number changes only this page: every state has its own way to correct a recorded deed.",
  },
  {
    q: "Does Spector search titles or record deeds?",
    a: "No. You order the search and record the deed the way you do now. Spector keeps what comes back with the matter, and the waiting list shows what hasn’t.",
  },
  {
    q: "Does the AI fill in the lease table?",
    a: "No. You or your paralegal fill in each answer, and the table keeps its page and the passage behind it. You can also ask about a lease in the matter’s chat, and the answer names the document it came from.",
  },
  {
    q: "Can a deed be signed in Spector?",
    a: "Plan on signing a deed in person. It needs a notary or witnesses, and the county has to accept it. The agreements you send from Spector, like your engagement letter, can be signed on a phone.",
  },
];

const HOMES = TEMPLATES.filter((t) => t.shelf.slug === "homes-land").length;

function Hero() {
  return (
    <section aria-labelledby="page-title" className="land-hero">
      <LandHero>
        <Shell className="land-words">
          <h1 id="page-title" className={clsx(H1, "max-w-[9.4em] lg:text-[66px]!")}>
            Real estate law software, from the <Turn>point of beginning</Turn>
          </h1>
          <p className={clsx(HERO_LEDE, "mt-5 max-w-[27rem]")}>Deeds, leases and closings in one workspace. Change the length of a line and see the boundary come apart.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href={SITE_LINKS.startFree} className={siteButton("white")}>
              {START_TRIAL}
            </Link>
            <a href="#check" className={siteButton("glass")}>
              Check your own deed
            </a>
          </div>
        </Shell>
      </LandHero>
      <Clouds name="pricing-front" className="land-bank" />
    </section>
  );
}

function TheCheck() {
  return (
    <section id="check" aria-labelledby="check-title" className={clsx("scroll-mt-16", SECTION_Y)}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="check-title" className={clsx(H2, "max-w-[15ch]")}>
            Paste a description. <Soft>See if it comes home.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[44ch] lg:pb-1")}>The last line of a deed has to end where the first one began. This walks every line for you, in feet, rods, chains or varas.</p>
        </div>
        <DeedCheck />
        <div className="flex flex-col lg:flex-row lg:items-baseline lg:justify-between lg:gap-10">
          <SampleNote>It&rsquo;s worked out in your browser, and nothing you paste is sent to us. 3 Orchard Lane and the farm are made up.</SampleNote>
          <p className="mt-4 text-[15px] leading-6">
            <Link href="/legal-templates/homes-land" className="font-medium text-cta-ink underline decoration-cta-ink/35 underline-offset-4 hover:decoration-current">
              See all {HOMES} free deeds, leases and notices
            </Link>
          </p>
        </div>
      </Shell>
    </section>
  );
}

function TheClosing() {
  return (
    <section aria-labelledby="key-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="key-title" className={clsx(H2, "max-w-[16ch]")}>
            Nobody gets the keys <Soft>until the last paper&rsquo;s in.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:pb-1")}>A matter&rsquo;s waiting list says who has each paper, what counts as done, who&rsquo;s chasing it and when to look again.</p>
        </div>
        <ClosingKey />
      </Shell>
    </section>
  );
}

function TheLeases() {
  return (
    <section aria-labelledby="leases-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="leases-title" className={H2}>
            Your client is buying the building. <br className="max-md:hidden" />
            <Soft>Seven leases come with it.</Soft>
          </h2>
        </div>
        <p className={clsx(LEDE, "mt-5 max-w-[62ch]")}>Put them in one table and ask each the same question. You fill in the answers, and every one keeps its page and the sentence it came from.</p>
        <Building />
        <SampleNote>40 Market Street, its tenants and their leases are made up.</SampleNote>
      </Shell>
    </section>
  );
}

function Recorded() {
  return (
    <div className="rec">
      <div className="rec-stamp">
        <p>Registry of Deeds</p>
        <p>January 29, 2027, 3:42 PM</p>
        <p>Book 9114, page 207</p>
      </div>
      <p className="rec-name">Deed of personal representative</p>
      <p>Helen Greer, personal representative of the estate of Walter Greer, grants to Ana Lund and Tobias Lund the land and buildings at 3 Orchard Lane, Yarmouth, Maine:</p>
      <p>{deed(AS_DEEDED)}</p>
    </div>
  );
}

export function PropertyPage() {
  return (
    <ALot>
      <ProductPage slug="real-estate" questions={QUESTIONS} hero={<Hero />}>
        <TheCheck />
        <TheClosing />
        <TheLeases />
        <FaqSection
          questions={QUESTIONS}
          title={
            <>
              Before you <Soft>bring a closing in</Soft>
            </>
          }
          lead="What it does for a deed, a lease and a closing, and what still takes a surveyor, a notary or the county."
        />
        <MoreOfSpector current="real-estate" />
        <ClosingCard
          titleId="closing-title"
          title={
            <>
              Start with the closing <Soft>that&rsquo;s already late.</Soft>
            </>
          }
          lead="Open a matter, list what it’s waiting for, and put a name and a date on every line."
          note={TRIAL_NOTE}
          picture={<Recorded />}
        >
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href={SITE_LINKS.startFree} className={siteButton("primary")}>
              {START_TRIAL}
            </Link>
            <Link href="/try/matters/pier4" className={siteButton("secondary")}>
              Open a sample lease
            </Link>
          </div>
        </ClosingCard>
      </ProductPage>
    </ALot>
  );
}
