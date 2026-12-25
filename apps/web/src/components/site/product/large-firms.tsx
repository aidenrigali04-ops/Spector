import { clsx } from "clsx";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS } from "../links";
import { FaqSection } from "../sections";
import { TalkToUs } from "../talk-to-us";
import { EveryMatter } from "./large-firms-parts";
import type { PageQuestion } from "./pages";
import { HeroScene } from "./scene";
import { H1, HERO_LEDE, MoreOfSpector, ProductPage, Turn } from "./shell";
import Link from "next/link";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Do you support single sign-on?",
    a: "Not yet. People sign in with a password and a code sent to their email. If your firm requires SSO, tell us, and we’ll let you know when it’s ready.",
  },
  {
    q: "Do you have a SOC 2 report?",
    a: "Not yet. The Security page lists what we have today and what we don’t, so your risk team can decide early.",
  },
  {
    q: "Does it connect to iManage, NetDocuments or Elite?",
    a: "Not yet. You can bring clients in from a spreadsheet and documents in as Word files or PDFs. That’s why we suggest starting with one practice group.",
  },
  {
    q: "How do ethical walls work with the AI?",
    a: "Spector reads as the person asking. If someone is walled off from a matter, their questions can’t reach it, and the answer won’t hint that it exists.",
  },
  {
    q: "How is it priced?",
    a: "Talk to us. We’ll look at how many people would use it and for what, and agree a plan with you.",
  },
];

function Hero() {
  return (
    <section aria-labelledby="page-title" className="relative isolate overflow-hidden bg-white">
      <HeroScene name="large-firms" />
      <Shell className="hero-room">
        <div className="text-white [text-shadow:0_1px_18px_rgb(6_40_150/0.45)]">
          <h1 id="page-title" className={clsx(H1, "max-w-[10ch]")}>
            Legal AI that knows its <Turn>place</Turn>
          </h1>
          <p className={clsx(HERO_LEDE, "mt-6 max-w-[27rem]")}>Research, drafting and matters for larger firms, behind the same walls, approvals and record as your people.</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <TalkToUs plan="Firm" featured className="h-12! w-auto!" />
            <Link href={SITE_LINKS.demo} className={siteButton("glass")}>
              Look around
            </Link>
          </div>
        </div>
      </Shell>
    </section>
  );
}

const RULES: [string, string, string][] = [
  ["Reads", "Only what the person asking may open", "A walled matter stays out of its answers"],
  ["Cites", "The page behind each statement", "Citations are checked against the opinion"],
  ["Waits", "For a person before anything leaves", "Change the letter and the approval is undone"],
  ["Records", "What it did, beside everyone else’s work", "Owners and admins can read it. Nobody can edit it"],
];

function SameRules() {
  return (
    <section aria-labelledby="rules-title" className={SECTION_Y}>
      <Shell>
        <h2 id="rules-title" className={clsx(H2, "max-w-[17ch]")}>
          Treat it like a <span className="whitespace-nowrap">first-year.</span> <Soft>We do.</Soft>
        </h2>
        <dl className="mt-10 border-t border-ink md:mt-12">
          {RULES.map(([t, a, b]) => (
            <div key={t} className="grid gap-x-10 gap-y-1.5 border-b border-line-strong py-7 md:grid-cols-[minmax(0,4fr)_minmax(0,5fr)_minmax(0,5fr)] md:items-baseline">
              <dt className="text-[40px] leading-none font-medium tracking-[-0.05em] text-cta md:text-[56px]">{t}</dt>
              <dd className="text-[20px] leading-[1.35] font-medium tracking-[-0.02em] text-ink max-md:mt-2">{a}</dd>
              <dd className="text-[16px] leading-[1.6] text-ink-2">{b}</dd>
            </div>
          ))}
        </dl>
      </Shell>
    </section>
  );
}

const STEPS: { n: string; t: string; b: string; h: string; look: string }[] = [
  { n: "One group", t: "Start with a practice group", b: "Ten people and their live matters, with your own rules for who sees what.", h: "lg:h-[250px]", look: "bg-[#c6d6ff] text-[#14284a]" },
  { n: "One list", t: "Bring in every name", b: "Clients, former clients and opposing parties, so a conflict check covers the whole firm.", h: "lg:h-[330px]", look: "bg-cta text-white" },
  { n: "Every floor", t: "Open it to the firm", b: "Invite by role. By then you have your own record of how it was used.", h: "lg:h-[410px]", look: "bg-[#14284a] text-white" },
];

function Climb() {
  return (
    <section aria-labelledby="climb-title" className={SECTION_Y}>
      <Shell>
        <div className="lg:relative">
          <div className="lg:absolute lg:top-0 lg:left-0">
            <h2 id="climb-title" className={clsx(H2, "max-w-[13ch]")}>
              Take the stairs, <Soft>not the leap.</Soft>
            </h2>
            <p className={clsx(LEDE, "mt-5 max-w-[34ch]")}>No firm-wide rollout on day one. Each step has to earn the next.</p>
          </div>
          <ol className="grid gap-3 max-lg:mt-10 lg:grid-cols-3 lg:items-end lg:gap-0 lg:pt-[150px]">
            {STEPS.map((s) => (
              <li key={s.n} className={clsx("flex flex-col justify-end p-7 max-lg:rounded-md sm:p-9 lg:first:rounded-l-md lg:last:rounded-tr-md lg:last:rounded-br-md", s.h, s.look)}>
                <span className="text-[30px] leading-none font-medium tracking-[-0.045em] md:text-[40px]">{s.n}</span>
                <span className="mt-5 text-[18px] leading-6 font-medium">{s.t}</span>
                <span className="mt-2 max-w-[36ch] text-[16px] leading-[1.6]">{s.b}</span>
              </li>
            ))}
          </ol>
        </div>
      </Shell>
    </section>
  );
}

function Pilot() {
  const rows: [string, string][] = [
    ["Who", "Real estate litigation, ten people"],
    ["What", "Research, briefs and deadlines"],
    ["Walls", "Set by your general counsel"],
    ["Review", "After 30 days, from the record"],
  ];
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[15px] text-ink-2">An example</p>
      <p className="mt-1 text-[26px] leading-tight font-medium tracking-[-0.035em] text-ink sm:text-[32px]">A first practice group</p>
      <dl className="mt-7 border-t border-line text-[16.5px]">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[92px_minmax(0,1fr)] border-b border-line py-[18px]">
            <dt className="text-muted">{k}</dt>
            <dd className="text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function LargeFirmsPage() {
  return (
    <ProductPage slug="large-firms" questions={QUESTIONS} hero={<Hero />}>
      <EveryMatter />
      <SameRules />
      <Climb />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>ask your risk team.</Soft>
          </>
        }
        lead="Sign-on, reports, integrations and price, answered plainly."
        prompt={{ title: "Rather see it first?", body: "Open the sample firm", href: SITE_LINKS.demo, action: "Look around" }}
      />
      <MoreOfSpector current="large-firms" />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            Which group <Soft>would go first?</Soft>
          </>
        }
        lead="Tell us who they are and what slows them down. We’ll set it up with you."
        note="We reply by email. The group shown is an example."
        picture={<Pilot />}
      >
        <div className="mt-8">
          <TalkToUs plan="Firm" featured={false} className="w-auto!" primary />
        </div>
      </ClosingCard>
    </ProductPage>
  );
}
