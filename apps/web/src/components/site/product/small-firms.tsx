import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { Face } from "../frame";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS } from "../links";
import { FaqSection } from "../sections";
import type { PageQuestion } from "./pages";
import { HeroScene } from "./scene";
import { H1, HERO_LEDE, HeroActions, MoreOfSpector, ProductPage, Turn } from "./shell";
import { TheTable } from "./small-firms-parts";

const QUESTIONS: PageQuestion[] = [
  {
    q: "How do I add my colleagues?",
    a: "Invite them by email and pick a role: owner, admin, attorney, paralegal, billing or staff. You can change a role or remove someone at any time, and their work stays with the firm.",
  },
  {
    q: "Can we try it without moving everything?",
    a: "Yes. Start with one matter and the two or three people on it. Import your client list later, with a trial run first and an undo.",
  },
  {
    q: "Can two of us work on the same document?",
    a: "Yes, taking turns. One person types at a time while the others read and comment. Suggested edits and every earlier version are kept.",
  },
  {
    q: "What does it cost for a team?",
    a: "You can start free. For a firm, talk to us and we’ll set up a plan together. We haven’t published team prices yet.",
  },
  {
    q: "Do we have to replace our accounting software?",
    a: "No. Spector makes invoices and tracks what’s owed. It doesn’t do your books or your trust accounting.",
  },
];

function Hero() {
  return (
    <section aria-labelledby="page-title" className="relative isolate overflow-hidden bg-white">
      <HeroScene name="small-firms" />
      <Shell className="hero-high">
        <div className="mx-auto max-w-[940px] text-center text-white [text-shadow:0_1px_18px_rgb(6_40_150/0.4)]">
          <h1 id="page-title" className={H1}>
            Law firm software that seats <Turn>everyone</Turn>
          </h1>
          <p className={clsx(HERO_LEDE, "mx-auto mt-6 max-w-[37rem]")}>One place for a small firm&rsquo;s clients, matters, documents and billing, where each person sees what their role needs.</p>
          <HeroActions center className="mt-8" start="Bring your firm" sample="Look around a sample firm" sampleHref={SITE_LINKS.demo} />
        </div>
      </Shell>
    </section>
  );
}

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Mon"];

function Cover() {
  return (
    <section aria-labelledby="cover-title" className={SECTION_Y}>
      <Shell>
        <h2 id="cover-title" className={clsx(H2, "max-w-[17ch]")}>
          Dana&rsquo;s away until Friday. <Soft>The work isn&rsquo;t.</Soft>
        </h2>
        <div className="mt-11 overflow-x-auto md:mt-14" tabIndex={0} role="region" aria-label="A week of cover">
          <div className="grid min-w-[680px] grid-cols-6 text-[15px]">
            {WEEK.map((d, i) => (
              <span key={i} className={clsx("border-l border-line-strong pb-4 pl-3", i > 0 && i < 4 ? "text-muted" : "text-ink")}>
                {d}
              </span>
            ))}
            <span className="col-span-6 grid grid-cols-6 border-l border-line-strong pb-3">
              <span className="flex h-[74px] items-center gap-3 rounded-l-md bg-[#14284a] px-4 text-[17px] font-medium text-white">
                <Face initials="DH" tint="blue" className="size-8! text-[11px]!" /> Dana
              </span>
              <span className="col-span-3 flex h-[74px] items-center gap-3 bg-cta px-4 text-[17px] font-medium text-white">
                <Face initials="PS" tint="navy" className="size-8! text-[11px]!" /> Priya covers two matters
              </span>
              <span className="col-span-2 flex h-[74px] items-center gap-3 rounded-r-md bg-[#14284a] px-4 text-[17px] font-medium text-white">
                <Face initials="DH" tint="blue" className="size-8! text-[11px]!" /> Dana again
              </span>
            </span>
          </div>
        </div>
        <dl className="mt-8 grid gap-x-12 gap-y-7 md:grid-cols-3">
          {[
            ["Monday night", "Name the matters, the person and the last day. Existing walls still hold."],
            ["Until Thursday", "Priya works those two matters like any other. A third one stays out of sight."],
            ["Friday morning", "The access has ended by itself. What’s unfinished is back with Dana, and what’s done stays done."],
          ].map(([t, b]) => (
            <div key={t}>
              <dt className="text-[21px] font-medium tracking-[-0.03em] text-ink">{t}</dt>
              <dd className={clsx(LEDE, "mt-2 max-w-[38ch]")}>{b}</dd>
            </div>
          ))}
        </dl>
      </Shell>
    </section>
  );
}

const MOVE: [string, string, string][] = [
  ["Friday", "4:00 PM", "Export the client list from what you use now."],
  ["Saturday", "Half an hour", "See a trial run of the import. Fix the duplicates it finds, then save."],
  ["Sunday", "Ten minutes", "Add your logo and color, and invite everyone with their role."],
  ["Monday", "9:00 AM", "Open the matter you’re busiest with, together."],
];

function MoveIn() {
  return (
    <section aria-labelledby="move-title" className={SECTION_Y}>
      <Shell className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20">
        <div>
          <h2 id="move-title" className={H2}>
            Move in <Soft>over a weekend.</Soft>
          </h2>
          <p className={clsx(LEDE, "mt-5 max-w-[42ch]")}>You don&rsquo;t need a consultant or a kickoff call. This is an example of how a firm of five could do it. If the import goes wrong, undo it and try again.</p>
        </div>
        <ol>
          {MOVE.map(([day, when, what], i) => (
            <li key={day} className={clsx("grid gap-x-8 gap-y-1 border-t py-6 sm:grid-cols-[200px_minmax(0,1fr)]", i === MOVE.length - 1 ? "border-cta" : "border-line-strong")}>
              <span className={clsx("text-[32px] leading-none font-medium tracking-[-0.045em] sm:text-[40px]", i === MOVE.length - 1 ? "text-cta" : "text-ink")}>{day}</span>
              <span className="text-[17px] leading-7 text-ink max-sm:mt-2">
                <span className="block text-[15px] text-muted">{when}</span>
                {what}
              </span>
            </li>
          ))}
        </ol>
      </Shell>
    </section>
  );
}

function Everyone() {
  const rows: [string, "navy" | "blue" | "pale", string, string][] = [
    ["DH", "navy", "Dana", "Approving the letter to Harbor Point"],
    ["PS", "blue", "Priya", "In the reply brief, page 6"],
    ["LM", "pale", "Lee", "Logging the discovery responses"],
    ["SO", "pale", "Sam", "Preparing November’s invoices"],
  ];
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[26px] leading-tight font-medium tracking-[-0.035em] text-ink sm:text-[32px]">Monday, 9:20 AM</p>
      <ul className="mt-6 border-t border-line">
        {rows.map(([i, t, n, w]) => (
          <li key={n} className="flex items-center gap-4 border-b border-line py-4">
            <Face initials={i} tint={t} className="size-10! text-[13px]!" />
            <span>
              <b className="block text-[17px] leading-6 font-medium text-ink">{n}</b>
              <span className="block text-[15px] leading-6 text-ink-2">{w}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SmallFirmsPage() {
  return (
    <ProductPage slug="small-firms" questions={QUESTIONS} hero={<Hero />}>
      <TheTable />
      <Cover />
      <MoveIn />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>bring everyone.</Soft>
          </>
        }
        lead="Adding people, trying it small, and what it won’t replace."
        prompt={{ title: "Two of you on a case?", body: "Try it on that one, free", href: "/sign-up", action: "Bring your firm" }}
      />
      <MoreOfSpector current="small-firms" />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            There&rsquo;s a chair <Soft>for each of you.</Soft>
          </>
        }
        lead="Start with one matter and the people on it. Add the rest of the firm when it’s earned it."
        note="Free to start, no card needed. The firm shown is a sample."
        picture={<Everyone />}
      >
        <Link href="/sign-up" className={siteButton("primary", "mt-8")}>
          Bring your firm
        </Link>
      </ClosingCard>
    </ProductPage>
  );
}
