import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";
import { FaqSection } from "../sections";
import { AskIt, Drawer } from "./matters-parts";
import type { PageQuestion } from "./pages";
import { HeroScene } from "./scene";
import { H1, HERO_LEDE, HeroActions, MoreOfSpector, ProductPage, Turn } from "./shell";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";

const QUESTIONS: PageQuestion[] = [
  {
    q: "What can a matter hold?",
    a: "Its people and parties, documents, deadlines and events, tasks, discovery requests and responses, offers, the case theory, agreements, time and invoices, and the chats you’ve had with Spector about it.",
  },
  {
    q: "Can everyone at the firm open every matter?",
    a: "By default a matter is open to the firm. You can limit one to its team, or wall a person off from it. A walled person can’t find it in lists, search, chat or reports.",
  },
  {
    q: "Where do Spector’s answers come from?",
    a: "From the documents and records on the matter, and only the ones you’re allowed to open. Each answer names its source, so you can read the passage yourself.",
  },
  {
    q: "Can I fit it to how my practice works?",
    a: "Yes. Matters move through stages you name, and you can add your own fields, saved views and layouts.",
  },
  {
    q: "Who sees counsel’s notes and the case theory?",
    a: "The firm’s lawyers who can open the matter. Paralegals can log an offer or a discovery response, but they don’t see strategy.",
  },
];

function Hero() {
  return (
    <section aria-labelledby="page-title" className="relative isolate overflow-hidden bg-white">
      <HeroScene name="matters" />
      <Shell className="hero-room">
        <div className="text-white [text-shadow:0_1px_18px_rgb(6_40_150/0.4)]">
          <h1 id="page-title" className={clsx(H1, "max-w-[11ch]")}>
            Matter management without the <Turn>digging</Turn>
          </h1>
          <p className={clsx(HERO_LEDE, "mt-6 max-w-[29rem]")}>The people, the papers, the dates and the theory of the case, all in one place. Ask it a question and it shows you the page.</p>
          <HeroActions className="mt-8" sample="Look through a sample" sampleHref="/try/matters" />
        </div>
      </Shell>
    </section>
  );
}

/* Two sides closing in on a number, in thousands of dollars. */
const OFFERS: { when: string; ours?: number; theirs?: number; what: string }[] = [
  { when: "Nov 6", ours: 85, what: "We ask for $85,000" },
  { when: "Nov 14", theirs: 12, what: "They offer $12,000" },
  { when: "Nov 24", ours: 68, what: "We come down to $68,000" },
  { when: "Dec 3", theirs: 30, what: "They raise it to $30,000" },
  { when: "Dec 12", ours: 52, what: "We ask for $52,000, and their fees" },
  { when: "Dec 19", theirs: 41, what: "They offer $41,000, open until January 5" },
];
const X = (i: number) => 40 + i * 224;
const Y = (k: number) => 330 - k * 3.4;
const line = (side: "ours" | "theirs") =>
  OFFERS.flatMap((o, i) => (o[side] === undefined ? [] : [`${X(i)},${Y(o[side])}`])).join(" L");

function Offers() {
  return (
    <section aria-labelledby="offers-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <h2 id="offers-title" className={clsx(H2, "max-w-[16ch]")}>
            $11,000 apart, <Soft>and closing.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[44ch] lg:pb-1")}>Every offer keeps its terms, its deadline and the letter it came in. When the terms change, your client&rsquo;s last instruction reopens, so nobody answers a new offer with an old yes.</p>
        </div>
        <svg aria-hidden="true" viewBox="0 0 1200 350" className="mt-10 w-full overflow-visible max-sm:hidden">
          <path d={`M${line("ours")} L${X(5)},${Y(52)} L${X(5)},${Y(41)} L${line("theirs").split(" L").reverse().join(" L")} L${X(0)},${Y(12)} Z`} fill="#dfe8ff" />
          <path d={`M${line("ours")} L${X(5)},${Y(52)}`} fill="none" stroke="#14284a" strokeWidth="3" />
          <path d={`M${X(0)},${Y(12)} L${line("theirs")}`} fill="none" stroke="#2457f5" strokeWidth="3" />
          {OFFERS.map((o, i) => {
            const k = (o.ours ?? o.theirs)!;
            const ours = o.ours !== undefined;
            return (
              <g key={o.when}>
                <circle cx={X(i)} cy={Y(k)} r="8" fill={ours ? "#14284a" : "#2457f5"} stroke="#fff" strokeWidth="3" />
                <text x={X(i)} y={Y(k) + (ours ? -22 : 40)} textAnchor={i === 0 ? "start" : i === 5 ? "end" : "middle"} fontSize="24" fontWeight="500" letterSpacing="-0.8" fill={ours ? "#14284a" : "#1d47d1"}>
                  ${k},000
                </text>
              </g>
            );
          })}
        </svg>
        <ol className="mt-8 grid border-t border-line-strong sm:grid-cols-2 sm:gap-x-12 lg:grid-cols-3">
          {OFFERS.map((o) => (
            <li key={o.when} className="flex gap-5 border-b border-line-strong py-4 text-[16px] leading-6">
              <span className="w-14 shrink-0 text-muted">{o.when}</span>
              <span className={o.ours === undefined ? "text-cta-ink" : "text-ink"}>{o.what}</span>
            </li>
          ))}
        </ol>
        <SampleNote>A sample negotiation.</SampleNote>
      </Shell>
    </section>
  );
}

function Morning() {
  const rows: [string, string][] = [
    ["The reply brief is due January 4", "Two citations still need you"],
    ["Request 7 is six days late", "Letters to other tenants, from Harbor Point"],
    ["Jordan hasn’t answered the $41,000 offer", "It’s open until January 5"],
  ];
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[15px] text-ink-2">Ellis lease dispute</p>
      <p className="mt-1 text-[24px] leading-tight font-medium tracking-[-0.035em] text-ink sm:text-[30px]">Three things need you</p>
      <ol className="mt-7 border-t border-line">
        {rows.map(([a, b]) => (
          <li key={a} className="border-b border-line py-[18px]">
            <b className="block text-[17px] leading-snug font-medium tracking-[-0.015em] text-ink">{a}</b>
            <span className="mt-0.5 block text-[15px] text-ink-2">{b}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function MattersPage() {
  return (
    <ProductPage slug="matters" questions={QUESTIONS} hero={<Hero />}>
      <Drawer />
      <AskIt />
      <Offers />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>file it here.</Soft>
          </>
        }
        lead="What goes in, who can look, and where answers come from."
        prompt={{ title: "Have a case in mind?", body: "Set it up in minutes", href: SITE_LINKS.startFree, action: START_TRIAL }}
      />
      <MoreOfSpector current="matters" />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            Which case <Soft>keeps you up?</Soft>
          </>
        }
        lead="Start with that one. Add its papers and dates, and see what needs you first."
        note={`${TRIAL_NOTE} The matter shown is a sample.`}
        picture={<Morning />}
      >
        <Link href="/sign-up" className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </ProductPage>
  );
}
