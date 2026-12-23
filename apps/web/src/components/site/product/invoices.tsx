import { clsx } from "clsx";
import Link from "next/link";
import type { CSSProperties } from "react";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";
import { FaqSection } from "../sections";
import { MakeInvoice, Tenths } from "./invoices-parts";
import type { PageQuestion } from "./pages";
import { HeroScene } from "./scene";
import { H1, HERO_LEDE, HeroActions, MoreOfSpector, ProductPage, Turn } from "./shell";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Can clients pay online?",
    a: "Not by card yet. Your own payment instructions go on every invoice. When a check, a wire or cash arrives you record it, in full or in part, and the invoice shows what’s still due.",
  },
  {
    q: "Does Spector hold trust money?",
    a: "No. It doesn’t hold funds or keep a trust balance. Keep your trust accounting where it is.",
  },
  {
    q: "Who can see what the firm bills?",
    a: "Owners, admins, billing staff and attorneys. Paralegals and other staff see their own time and expenses, and nobody else’s rates or invoices.",
  },
  {
    q: "What if an invoice is wrong after it’s final?",
    a: "Void it. It keeps its number, so the sequence has no gaps, and its lines can’t be edited by anyone. Then make a corrected one.",
  },
  {
    q: "Can I bill a flat fee?",
    a: "Yes. An invoice can hold time, flat fees and expenses together, with a discount as a percentage or an amount.",
  },
];

function Hero() {
  return (
    <section aria-labelledby="page-title" className="relative isolate overflow-hidden bg-white">
      <HeroScene name="invoices" />
      <Shell className="hero-room">
        <div className="text-white [text-shadow:0_1px_18px_rgb(6_40_150/0.4)]">
          <h1 id="page-title" className={clsx(H1, "max-w-[12ch]")}>
            Legal time tracking that ends in an <Turn>invoice</Turn>
          </h1>
          <p className={clsx(HERO_LEDE, "mt-6 max-w-[30rem]")}>Track the call while you&rsquo;re on it. When it&rsquo;s time to bill, every hour and expense goes onto the draft at the right rate.</p>
          <HeroActions className="mt-8" sample="Open sample invoices" sampleHref="/try/invoices" />
        </div>
      </Shell>
    </section>
  );
}

const RATES: { where: string; who: string; rate: string; used?: boolean }[] = [
  { where: "Priya’s standard rate", who: "Every client", rate: "$425" },
  { where: "Agreed with Jordan Ellis", who: "All of Jordan’s matters", rate: "$410" },
  { where: "Agreed for the lease dispute", who: "This matter, from December 2", rate: "$400", used: true },
];

function Rates() {
  return (
    <section aria-labelledby="rates-title" className={SECTION_Y}>
      <Shell>
        <h2 id="rates-title" className={clsx(H2, "max-w-[16ch]")}>
          The rate you agreed, <Soft>every time.</Soft>
        </h2>
        <ol className="mt-10 md:mt-12">
          {RATES.map((r, i) => (
            <li key={r.where} className={clsx("flex items-baseline justify-between gap-x-5 border-t py-6 sm:ml-(--in) sm:gap-x-8", r.used ? "border-ink" : "border-line-strong")} style={{ "--in": `${i * 6}%` } as CSSProperties}>
              <span>
                <span className={clsx("block text-[22px] leading-[1.25] font-medium tracking-[-0.03em] md:text-[28px]", r.used ? "text-ink" : "text-muted")}>{r.where}</span>
                <span className="mt-1 block text-[15.5px] leading-6 text-ink-2">{r.who}</span>
              </span>
              {r.used ? (
                <span className="text-[44px] leading-none font-medium tracking-[-0.05em] text-cta tabular-nums md:text-[72px]">{r.rate}</span>
              ) : (
                <s className="text-[36px] leading-none font-medium tracking-[-0.05em] text-[#7b879a] tabular-nums md:text-[56px]">{r.rate}</s>
              )}
            </li>
          ))}
        </ol>
        <p className={clsx(LEDE, "mt-4 max-w-[60ch]")}>The closest rate wins: the matter&rsquo;s, then the client&rsquo;s, then the lawyer&rsquo;s own. Raise your rates in January and December&rsquo;s hours keep December&rsquo;s price.</p>
      </Shell>
    </section>
  );
}

const MONEY: { name: string; amount: string; share: number; look: string; body: string }[] = [
  { name: "Unbilled", amount: "$12,480", share: 24, look: "bg-[#b9cbff]", body: "Work nobody has billed yet" },
  { name: "Outstanding", amount: "$18,900", share: 36, look: "bg-cta", body: "Billed and not yet due" },
  { name: "Past due", amount: "$4,150", share: 9, look: "bg-[#d9354f]", body: "Three invoices to chase" },
  { name: "Paid", amount: "$16,320", share: 31, look: "bg-[#14284a]", body: "In December so far" },
];

function MoneyBar() {
  return (
    <section aria-labelledby="money-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <h2 id="money-title" className={clsx(H2, "max-w-[15ch]")}>
            Where the money is <Soft>on a Tuesday.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[42ch] lg:pb-1")}>Open Invoices and the first thing you see is what&rsquo;s unbilled, what&rsquo;s owed and what&rsquo;s late. Press any of them for the list behind it.</p>
        </div>
        <div aria-hidden="true" className="mt-11 flex h-24 gap-1 overflow-hidden rounded-md md:h-32">
          {MONEY.map((m) => (
            <span key={m.name} className={m.look} style={{ width: `${m.share}%` }} />
          ))}
        </div>
        <dl className="mt-6 grid gap-x-1 gap-y-6 max-md:grid-cols-2 md:grid-cols-[24fr_36fr_9fr_31fr]">
          {MONEY.map((m) => (
            <div key={m.name} className={clsx(m.name === "Past due" && "md:min-w-[150px] md:-translate-x-10")}>
              <dt className="flex items-center gap-2 text-[15.5px] text-ink-2">
                <span aria-hidden="true" className={clsx("size-3 rounded-[2px]", m.look)} />
                {m.name}
              </dt>
              <dd>
                <span className="mt-2 block text-[28px] leading-[1.15] font-medium tracking-[-0.045em] text-ink tabular-nums md:text-[34px]">{m.amount}</span>
                <span className="mt-1 block text-[14.5px] leading-5 text-ink-2">{m.body}</span>
              </dd>
            </div>
          ))}
        </dl>
        <SampleNote>A sample firm&rsquo;s December.</SampleNote>
      </Shell>
    </section>
  );
}

function Timer() {
  const rows: [string, string, string][] = [
    ["Call with Jordan Ellis", "Ellis lease dispute", "0.4"],
    ["Marked up the lease", "Ellis lease dispute", "1.2"],
    ["Site photos with Ada", "Okafor site claim", "0.8"],
  ];
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[15px] text-ink-2">Running now, Okafor site claim</p>
      <p className="mt-1 text-[60px] leading-none font-medium tracking-[-0.06em] text-cta tabular-nums sm:text-[76px]">0:17:42</p>
      <ul className="mt-8 border-t border-line">
        {rows.map(([what, on, h]) => (
          <li key={what} className="flex items-baseline justify-between gap-4 border-b border-line py-4">
            <span>
              <b className="block text-[16.5px] font-medium tracking-[-0.015em] text-ink">{what}</b>
              <span className="text-[14.5px] text-ink-2">{on}</span>
            </span>
            <span className="text-[17px] text-ink tabular-nums">{h}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function InvoicesPage() {
  return (
    <ProductPage slug="invoices" questions={QUESTIONS} hero={<Hero />}>
      <Tenths />
      <MakeInvoice />
      <Rates />
      <MoneyBar />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>bill with it.</Soft>
          </>
        }
        lead="Payments, trust money, and who sees the numbers."
        prompt={{ title: "On a call soon?", body: "Time it", href: SITE_LINKS.startFree, action: START_TRIAL }}
      />
      <MoreOfSpector current="invoices" />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            The clock <Soft>is running.</Soft>
          </>
        }
        lead="Start a timer on your next call and see it on a draft by the end of the day."
        note={`${TRIAL_NOTE} The entries shown are samples.`}
        picture={<Timer />}
      >
        <Link href="/sign-up" className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </ProductPage>
  );
}
