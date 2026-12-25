import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { FaqSection } from "../sections";
import { BusyWeek, CountIt, SecondLawyer } from "./calendar-parts";
import type { PageQuestion } from "./pages";
import { HeroScene } from "./scene";
import { H1, HERO_LEDE, HeroActions, MoreOfSpector, ProductPage, Turn } from "./shell";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Does Spector know my court’s rules?",
    a: "Not yet. You enter the count the rule gives, such as 14 days after service, and Spector does the counting. It counts calendar days and moves a last day off a weekend. It doesn’t count court holidays, and it tells you so on every date.",
  },
  {
    q: "Who gets the reminders?",
    a: "Both the responsible attorney and the backup, inside Spector: 7, 3 and 1 days before, and on the morning itself. Email reminders aren’t available yet.",
  },
  {
    q: "What happens when a judge changes the schedule?",
    a: "Enter the amended order once. Spector lists each old date beside the new one, and the calendar changes only when someone who may edit those events approves the group.",
  },
  {
    q: "Can new clients book time with me?",
    a: "Yes. After your intake form, they pick from times you’re open. They never see what else is on your calendar, and the consultation lands on it with their name.",
  },
  {
    q: "Does it work with Google Calendar or Outlook?",
    a: "You can import a calendar file from either one and export any calendar of yours. Live sync isn’t available yet.",
  },
];

function Hero() {
  return (
    <section aria-labelledby="page-title" className="relative isolate overflow-hidden bg-white">
      <HeroScene name="calendar" />
      <Shell className="hero-room">
        <div className="text-white [text-shadow:0_1px_18px_rgb(6_40_150/0.45)]">
          <h1 id="page-title" className={clsx(H1, "max-w-[10ch]")}>
            The legal calendar that&rsquo;s checked <Turn>twice</Turn>
          </h1>
          <p className={clsx(HERO_LEDE, "mt-6 max-w-[27rem]")}>Deadlines are counted from the day that starts the clock. Then a second lawyer confirms each one.</p>
          <HeroActions className="mt-8" sample="Open a sample week" sampleHref="/try/calendar" />
        </div>
      </Shell>
    </section>
  );
}

const REMINDERS: [string, string][] = [
  ["7 days", "Time to write it"],
  ["3 days", "Time to finish it"],
  ["1 day", "Time to file it"],
  ["8:00 AM", "The day itself"],
];

function Reminders() {
  return (
    <section aria-labelledby="remind-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <h2 id="remind-title" className={clsx(H2, "max-w-[15ch]")}>
            Two people know. <Soft>Four times.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[44ch] lg:pb-1")}>Every deadline has a responsible attorney and a backup, and both are reminded. If the date passes, it stays in view as overdue until someone deals with it.</p>
        </div>
        {/* The steps close in on the day, as the reminders do. */}
        <ol className="mt-12 grid gap-y-8 sm:grid-cols-[7fr_5fr_4fr_4fr]">
          {REMINDERS.map(([when, what], i) => (
            <li key={when} className="border-t-[3px] border-cta pt-4" style={{ borderColor: ["#b9cbff", "#7d9dfb", "#2457f5", "#14284a"][i] }}>
              <span className="block text-[30px] leading-tight font-medium tracking-[-0.04em] text-ink md:text-[38px]">{when}</span>
              <span className="mt-1 block text-[16px] text-ink-2">{what}</span>
            </li>
          ))}
        </ol>
      </Shell>
    </section>
  );
}

function Today() {
  const rows: [string, string, string][] = [
    ["Today", "Reply brief, Ellis", "Confirmed by Dana"],
    ["Thu, Jan 14", "Consultation, Maya Chen", "Booked from your site"],
    ["Thu, Jan 21", "Opposition due, Okafor", "Waiting for Dana"],
    ["Mon, Feb 8", "Experts disclosed, Okafor", "Moved off a Saturday"],
  ];
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[17px] font-medium text-ink">What&rsquo;s coming</p>
      <ul className="mt-5 border-t border-line">
        {rows.map(([when, what, note], i) => (
          <li key={what} className="grid grid-cols-[92px_minmax(0,1fr)] gap-x-4 border-b border-line py-4">
            <span className={clsx("text-[15px]", i === 0 ? "font-medium text-cta-ink" : "text-muted")}>{when}</span>
            <span>
              <b className="block text-[16.5px] font-medium tracking-[-0.015em] text-ink">{what}</b>
              <span className={clsx("text-[14.5px]", i === 2 ? "text-warn" : "text-ink-2")}>{note}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function CalendarPage() {
  return (
    <ProductPage slug="calendar" questions={QUESTIONS} hero={<Hero />}>
      <CountIt />
      <SecondLawyer />
      <BusyWeek />
      <Reminders />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>count on it.</Soft>
          </>
        }
        lead="What it counts, who hears about it, and what it leaves to you."
        prompt={{ title: "Have a date to track?", body: "Count it now", href: SITE_LINKS.startFree, action: START_TRIAL }}
      />
      <MoreOfSpector current="calendar" />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            What&rsquo;s due <Soft>next?</Soft>
          </>
        }
        lead="Add the next deadline on your desk, and name the lawyer who’ll check it."
        note={`${TRIAL_NOTE} The dates shown are samples.`}
        picture={<Today />}
      >
        <Link href="/sign-up" className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </ProductPage>
  );
}
