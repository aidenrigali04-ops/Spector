import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS } from "../links";
import { FaqSection } from "../sections";
import type { PageQuestion } from "./pages";
import { HeroScene } from "./scene";
import { H1, HERO_LEDE, HeroActions, MoreOfSpector, ProductPage, Turn } from "./shell";
import { OrgChart } from "./solo-parts";

const QUESTIONS: PageQuestion[] = [
  {
    q: "What does it cost?",
    a: "You can start free, with no card. The free plan includes the workspace and your public lawyer profile. If you need more, talk to us and we’ll work it out with you.",
  },
  {
    q: "How long does it take to set up?",
    a: "You answer a few questions about your practice and land in your workspace. Add one matter and work on it. You can bring your client list over from a spreadsheet when you’re ready.",
  },
  {
    q: "What happens to a deadline when nobody else can check it?",
    a: "It stays marked as pending, so you know it’s been counted once. A second attorney can confirm it, such as co-counsel you add to your workspace.",
  },
  {
    q: "Can it help me find clients?",
    a: "Your free profile shows your practice areas and lets people ask for a consultation. It’s listed in the public directory after your bar admission is checked. We can’t promise how many will come.",
  },
  {
    q: "What if I hire someone?",
    a: "Invite them and pick a role. A paralegal sees the matters, but not what the firm bills.",
  },
];

function Hero() {
  return (
    <section aria-labelledby="page-title" className="relative isolate overflow-hidden bg-white">
      <HeroScene name="solo" />
      <Shell className="hero-room hero-early">
        <div className="text-white [text-shadow:0_1px_18px_rgb(6_40_150/0.4)]">
          <h1 id="page-title" className={clsx(H1, "max-w-[15ch]")}>
            Practice software for the lawyer who does it <Turn>all</Turn>
          </h1>
          <p className={clsx(HERO_LEDE, "mt-6 max-w-[30rem]")}>Intake, conflicts, drafting, deadlines and billing, in one workspace built so that one person can run it.</p>
          <HeroActions className="mt-8" start="Start free" sample="Look around a sample firm" sampleHref={SITE_LINKS.demo} />
        </div>
      </Shell>
    </section>
  );
}

/* A day from 7 to 7. `at` and `for` are hours. */
const DAY: { at: number; long: number; time: string; what: string; how: string; law?: boolean }[] = [
  { at: 7.6, long: 0.4, time: "7:40", what: "Coffee, and what needs you", how: "Two deadlines this week, one unsigned letter" },
  { at: 8.5, long: 2.5, time: "8:30", what: "Write the Okafor motion", how: "Drafted beside the file, with every case checked", law: true },
  { at: 11, long: 0.5, time: "11:00", what: "A new inquiry", how: "Conflicts already searched. You call back" },
  { at: 13, long: 2, time: "1:00", what: "Hearing", how: "The exhibits are on the matter, on your phone", law: true },
  { at: 15.5, long: 1, time: "3:30", what: "Client meeting", how: "The timer runs. Your notes go on the record", law: true },
  { at: 16.75, long: 0.35, time: "4:45", what: "Bill November", how: "The hours are already there" },
];

function ADay() {
  return (
    <section aria-labelledby="day-title" className={SECTION_Y}>
      <Shell>
        <h2 id="day-title" className={clsx(H2, "max-w-[16ch]")}>
          Home by six, <Soft>with the billing done.</Soft>
        </h2>
        <p className={clsx(LEDE, "mt-5 max-w-[52ch]")}>A made-up Tuesday, drawn to scale. The dark blue is the part you went to law school for.</p>
        <div aria-hidden="true" className="relative mt-11 h-24 overflow-hidden rounded-md bg-[#e3eaf6] md:h-36">
          {DAY.map((d) => (
            <span key={d.time} className={clsx("absolute inset-y-0", d.law ? "bg-[#14284a]" : "bg-cta")} style={{ left: `${((d.at - 7) / 11) * 100}%`, width: `calc(${(d.long / 11) * 100}% - 3px)` }} />
          ))}
        </div>
        <p aria-hidden="true" className="mt-2 flex justify-between text-[13.5px] text-muted">
          <span>7 AM</span>
          <span>Noon</span>
          <span>6 PM</span>
        </p>
        <ol className="mt-8 grid gap-x-12 sm:grid-cols-2 lg:grid-cols-3">
          {DAY.map((d) => (
            <li key={d.time} className="flex gap-5 border-t border-line-strong py-5">
              <span className="w-12 shrink-0 text-[17px] leading-7 text-muted tabular-nums">{d.time}</span>
              <span>
                <b className="block text-[19px] leading-7 font-medium tracking-[-0.025em] text-ink">{d.what}</b>
                <span className="block text-[15.5px] leading-6 text-ink-2">{d.how}</span>
              </span>
            </li>
          ))}
        </ol>
        <SampleNote>An example day. Yours will have more phone calls.</SampleNote>
      </Shell>
    </section>
  );
}

function BeFound() {
  return (
    <section aria-labelledby="found-title" className={SECTION_Y}>
      <Shell>
        <div className="grid overflow-hidden rounded-[14px] bg-[#0a4fdc] text-white md:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
          <div className="px-6 py-11 sm:px-14 sm:py-16">
            <h2 id="found-title" className="max-w-[13ch] text-[36px] leading-[1.05] font-medium tracking-[-0.042em] text-balance md:text-[52px]">
              No marketing department? Have a page.
            </h2>
            <p className="mt-5 max-w-[42ch] text-[17px] leading-7">Your free lawyer profile says what you do and where, and lets people ask for a consultation. The request arrives in your workspace with conflicts already searched.</p>
            <Link href={SITE_LINKS.claim} className={siteButton("onBlue", "mt-8")}>
              Claim your profile
            </Link>
          </div>
          <div className="flex items-end px-6 sm:px-14 md:pt-14 md:pl-0">
            {/* eslint-disable @next/next/no-img-element -- a small portrait, already sized. */}
            <div className="w-full rounded-t-[14px] bg-white px-7 pt-8 pb-9 text-ink shadow-[0_-10px_60px_-10px_rgb(4_24_100/0.5)]">
              <img src="/site/elena-park.webp" alt="" width={96} height={96} loading="lazy" className="size-24 rounded-lg object-cover" />
              <p className="mt-5 text-[26px] leading-tight font-medium tracking-[-0.035em]">Elena Park</p>
              <p className="mt-1.5 text-[16px] leading-6 text-ink-2">Tenant and housing disputes, Boston</p>
              <span className="mt-6 flex h-12 items-center justify-center rounded-md bg-cta text-[15.5px] font-medium text-white">Ask for a consultation</span>
            </div>
            {/* eslint-enable @next/next/no-img-element */}
          </div>
        </div>
        <SampleNote>Elena is fictional.</SampleNote>
      </Shell>
    </section>
  );
}

function Evening() {
  const rows = ["The Okafor motion is filed", "Maya Chen is booked for Thursday", "November’s invoices are approved", "Nothing is due tomorrow"];
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[15px] text-ink-2">Tuesday, 5:52 PM</p>
      <p className="mt-1 text-[26px] leading-tight font-medium tracking-[-0.035em] text-ink sm:text-[32px]">That&rsquo;s everything</p>
      <ul className="mt-7 border-t border-line">
        {rows.map((r) => (
          <li key={r} className="border-b border-line py-[18px] text-[17px] tracking-[-0.015em] text-ink">
            {r}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SoloPage() {
  return (
    <ProductPage slug="solo" questions={QUESTIONS} hero={<Hero />}>
      <OrgChart />
      <ADay />
      <BeFound />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>go it alone.</Soft>
          </>
        }
        lead="Cost, setup, and what happens when you’re the only lawyer."
        prompt={{ title: "Have half an hour?", body: "Set up your first matter, free", href: "/sign-up", action: "Start free" }}
      />
      <MoreOfSpector current="solo" />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            One lawyer <Soft>is enough.</Soft>
          </>
        }
        lead="Set up your practice this evening, and start tomorrow with one list instead of six apps."
        note="Free to start, no card needed. The day shown is a sample."
        picture={<Evening />}
      >
        <Link href="/sign-up" className={siteButton("primary", "mt-8")}>
          Start free
        </Link>
      </ClosingCard>
    </ProductPage>
  );
}
