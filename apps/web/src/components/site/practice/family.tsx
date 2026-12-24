import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import type { PageQuestion } from "../product/pages";
import { HERO_LEDE, MoreOfSpector, ProductPage, Turn } from "../product/shell";
import { FaqSection } from "../sections";
import { Clouds } from "../sky";
import { exampleOf, findTemplate, sheetOf } from "../templates/catalog";
import { resolve, type Line } from "../templates/format";
import { Fridge, PlanPart, Said, StateLines } from "./family-parts";
import { USUAL, type Usual } from "./nights";
import { ANightlyYear, NightsHero } from "./nights-hero";
import "../templates/templates.css";
import "./family.css";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Does Spector work out child support?",
    a: "No. The count of nights on this page is free to use, and each state’s line links to that state’s own page. For the amount, use your state’s worksheet or calculator.",
  },
  {
    q: "Where do the four states’ numbers come from?",
    a: "From each state’s own statute, worksheet or guide, read in December 2026. North Carolina’s is the version that takes effect on January 1, 2027. Other states draw their lines elsewhere, or have none, so check yours before you rely on a count.",
  },
  {
    q: "Can both parents sign a parenting plan in Spector?",
    a: "Ask your court first. The federal law on e-signatures leaves out divorce and other family law matters, and many courts want ink and a notary. Your own engagement letter can be signed on a phone.",
  },
  {
    q: "What does my client see?",
    a: "Only what you send. They open a link on their phone to fill in your questions, book a time with you or sign an engagement letter. They don’t need an account, and they don’t see your file.",
  },
  {
    q: "Can I keep one family’s matter from the rest of the firm?",
    a: "Yes. Limit a matter to the people working on it, and nobody else sees it in lists, in search or in an answer.",
  },
];

/** The plan's part about where the children live, as its template writes it for each schedule. */
const PARTS = Object.fromEntries(
  (Object.keys(USUAL) as Usual[]).map((u) => {
    const sheet = sheetOf(findTemplate("parenting-plan")!);
    const names = { one: "Noor Hassan", two: "Adil Hassan", home: "Noor Hassan’s", summer: "2" };
    const part = resolve(sheet, { ...exampleOf(sheet), ...names, ...USUAL[u].plan }).find((p) => p.key === "week")!;
    // Which answer wrote each line is the template's own business.
    for (const line of part.lines) delete line.by;
    return [u, part.lines];
  }),
) as Record<Usual, Line[]>;

function Hero() {
  return (
    <section aria-labelledby="page-title" className="fam-hero">
      <Clouds name="pricing" className="fam-sky" />
      <NightsHero>
        <h1 id="page-title" className="text-[44px] leading-[1.02] font-semibold tracking-[-0.04em] text-balance sm:text-[60px] lg:text-[4.75cqw]">
          Family law <br className="max-lg:hidden" />
          software for <br className="max-lg:hidden" />
          <Turn>every other</Turn> weekend
        </h1>
        <p className={clsx(HERO_LEDE, "mx-auto mt-4 max-w-[31rem] text-balance lg:text-[clamp(16px,1.44cqw,19px)]! lg:leading-[1.5]!")}>Choose a schedule and see the year it makes. Then run the case, and the ones after it, in one workspace.</p>
      </NightsHero>
    </section>
  );
}

function TheLines() {
  return (
    <section aria-labelledby="lines-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="lines-title" className={clsx(H2, "max-w-[17ch]")}>
            One more night <Soft>can change the math.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[42ch] lg:pb-1")}>In these four states, child support is worked out another way once the parent with less time has enough of the year&rsquo;s nights.</p>
        </div>
        <StateLines />
      </Shell>
    </section>
  );
}

function ThePage() {
  return (
    <section aria-labelledby="said-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="said-title" className={clsx(H2, "max-w-[15ch]")}>
            He said. She said. <Soft>Here&rsquo;s the page.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[42ch] lg:pb-1")}>Ask about anything in the file. Spector answers from the matter&rsquo;s own papers and shows you the page, so you can read it yourself.</p>
        </div>
        <Said />
        <SampleNote>The Hassans and their school are made up.</SampleNote>
      </Shell>
    </section>
  );
}

function ThePlan() {
  return (
    <section id="plan" aria-labelledby="plan-title" className={clsx("scroll-mt-16", SECTION_Y)}>
      <Shell className="plan-grid">
        <div>
          <h2 id="plan-title" className={H2}>
            Your schedule, <Soft>in the plan&rsquo;s own words.</Soft>
          </h2>
          <p className={clsx(LEDE, "mt-5 max-w-[42ch]")}>This is one part of our free parenting plan. The rest covers holidays, decisions, travel and moving, and your schedule goes with you.</p>
        </div>
        <PlanPart parts={PARTS} />
      </Shell>
    </section>
  );
}

export function FamilyPage() {
  return (
    <ANightlyYear>
      <ProductPage slug="family-law" questions={QUESTIONS} hero={<Hero />}>
        <TheLines />
        <ThePage />
        <ThePlan />
        <FaqSection
          questions={QUESTIONS}
          title={
            <>
              Before you <Soft>bring a family in</Soft>
            </>
          }
          lead="What it does in a family case, and what it leaves to you and the court."
        />
        <MoreOfSpector current="family-law" />
        <ClosingCard
          titleId="closing-title"
          title={
            <>
              Start with the family <Soft>that calls the most.</Soft>
            </>
          }
          lead="Open one matter, add its papers and put the hearing on the calendar. Your other files can wait."
          note={TRIAL_NOTE}
          picture={<Fridge />}
        >
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href={SITE_LINKS.startFree} className={siteButton("primary")}>
              {START_TRIAL}
            </Link>
            <Link href="/try/matters/parenting" className={siteButton("secondary")}>
              Open a sample family
            </Link>
          </div>
        </ClosingCard>
      </ProductPage>
    </ANightlyYear>
  );
}
