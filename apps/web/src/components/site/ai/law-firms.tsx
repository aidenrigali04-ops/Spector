import { clsx } from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { PRICE, SITE_LINKS, START_TRIAL, TRIAL_DAYS, TRIAL_NOTE } from "../links";
import type { PageQuestion } from "../product/pages";
import { Turn } from "../product/shell";
import { FaqSection } from "../sections";
import { SourceLink, TextLink } from "../text-link";
import { PolicyBuilder } from "./policy-builder";
import { AiPage, Guides, PRICE_ANSWER } from "./shell";
import { Stage } from "./stage";
import { VendorQuestions, type VendorQuestion } from "./vendor-questions";
import { WallDemo } from "./wall-demo";

const ABA = "https://businesslawtoday.org/2024/10/aba-ethics-opinion-generative-ai-offers-useful-framework/";
const SB_574 = "https://www.wilmerhale.com/en/insights/blogs/wilmerhale-privacy-and-cybersecurity-law/20261020-california-adopts-law-to-impose-new-guardrails-on-attorneys-and-arbitrators-use-of-ai";

const QUESTIONS: PageQuestion[] = [
  {
    q: "What should a law firm’s AI policy say?",
    a: "Which tool people may use, what may go into it, who checks the work, what clients and courts are told, how the time is billed, and who hears about a mistake. One page is enough, if everyone reads it.",
  },
  {
    q: "Does the ABA require a law firm to have an AI policy?",
    a: "Its Formal Opinion 512 says partners and other lawyers with managerial duties must set clear policies on what’s allowed, and supervise people so the policies are followed. Your own state’s rules are the ones that bind you, so read those too.",
  },
  {
    q: "Do ethical walls work with AI?",
    a: "Only if the AI reads as the person asking. In Spector the wall is a rule in the database, so a matter someone is walled off from can’t reach their answer. With any other tool, ask from the walled person’s account and see what comes back.",
  },
  {
    q: "What is the best AI for a law firm?",
    a: "One that shows its sources, respects your walls and fits the work you do. If your firm requires single sign-on or a SOC 2 report, Spector isn’t ready for you yet, and we’d rather you knew now.",
  },
  {
    q: "Can we start with one team?",
    a: "Yes, and we’d suggest it. Pick one practice group and a few live matters, set the walls you’d set anyway, and decide from the record of how people used it.",
  },
  {
    q: "Who is responsible when the AI gets it wrong?",
    a: "The lawyer who used it, and whoever supervises them. That’s why the policy has someone read all of it before it leaves the office.",
  },
  { q: "What does Spector cost?", a: PRICE_ANSWER },
];

/* ---------- Who can open a matter ---------- */

const GROUPS: { id: "team" | "rest" | "admins"; name: string; people: number }[] = [
  { id: "team", name: "The team", people: 3 },
  { id: "rest", name: "Everyone else", people: 9 },
  { id: "admins", name: "Owner and admins", people: 2 },
];
const SETTINGS: { name: string; line: string; can: ("team" | "rest" | "admins")[] }[] = [
  { name: "Open to firm", line: "Everyone at the firm can see it.", can: ["team", "rest", "admins"] },
  { name: "Team only", line: "The team, the owner and admins. A colleague covering for someone gets in until the day you set.", can: ["team", "admins"] },
  { name: "Walled", line: "Only the team. No one else, admins included.", can: ["team"] },
];

function WhoCanAsk() {
  return (
    <section aria-labelledby="access-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="access-title" className={clsx(H2, "max-w-[17ch]")}>
            Who can open a matter <Soft>is who can ask about it.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[44ch] lg:pb-1")}>You set this on each matter, and change it when the case does. Search, chat, reports and the calendar all follow it.</p>
        </div>
        <ul className="mt-10 border-t border-line-strong md:mt-12">
          {SETTINGS.map(({ name, line, can }) => (
            <li key={name} className="grid gap-x-14 gap-y-6 border-b border-line-strong py-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:items-center">
              <div>
                <h3 className="text-[28px] leading-none font-medium tracking-[-0.04em] text-ink md:text-[34px]">{name}</h3>
                <p className="mt-3 max-w-[40ch] text-[16px] leading-[1.6] text-ink-2">{line}</p>
              </div>
              <dl className="flex flex-wrap gap-x-9 gap-y-5 sm:gap-x-12">
                {GROUPS.map((g) => {
                  const on = can.includes(g.id);
                  return (
                    <div key={g.id} className={clsx("flex flex-col-reverse gap-2.5", g.id === "rest" && "max-sm:order-last")}>
                      <dt className={clsx("text-[14.5px]", on ? "text-ink" : "text-muted")}>
                        {g.name}
                        <span className="sr-only">{on ? " can open it" : " can’t open it"}</span>
                      </dt>
                      <dd aria-hidden="true" className="flex gap-1.5">
                        {Array.from({ length: g.people }, (_, i) => (
                          <span key={i} className={clsx("size-5 rounded-full sm:size-6", on ? "bg-cta" : "shadow-[inset_0_0_0_1.5px_#b9c4d6]")} />
                        ))}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </li>
          ))}
        </ul>
      </Shell>
    </section>
  );
}

/* ---------- The policy ---------- */

function OnePage() {
  return (
    <section aria-labelledby="policy-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="policy-title" className={clsx(H2, "max-w-[17ch]")}>
            An AI policy <Soft>people will read to the end.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:pb-1")}>
            The ABA&rsquo;s <SourceLink href={ABA}>Formal Opinion 512</SourceLink> says lawyers who manage others must set clear policies on AI. Fill in three blanks and yours is done.
          </p>
        </div>
        <PolicyBuilder />
        <p className="mt-8 max-w-[80ch] text-[15px] leading-[1.65] text-ink-2">
          A starting point, and no substitute for your state&rsquo;s own rules. The California lines come from <SourceLink href={SB_574}>Senate Bill 574</SourceLink>, which also limits which tools may hold a client&rsquo;s nonpublic information.
        </p>
      </Shell>
    </section>
  );
}

/* ---------- What to ask a vendor ---------- */

const ASK: VendorQuestion[] = [
  { q: "Do you train AI models on our work?", short: "No.", more: "We don’t use your work to train AI models." },
  { q: "Where does our text go when someone asks a question?", short: "To AI model providers.", more: "Only the passages needed to answer. To look up a citation, the citation and case name go to a public case-law database." },
  { q: "Do our ethical walls apply to the AI?", short: "Yes.", more: "It reads as the person asking. The database refuses before an answer is written." },
  { q: "What does it say when it can’t find the answer?", short: "That it can’t.", more: "A quote it can’t match word for word is taken out, and a case it can’t find is marked Not found." },
  { q: "Can it send anything on its own?", short: "No.", more: "A letter, filing or agreement waits until a person at your firm approves it." },
  { q: "Is there a record of what it did?", short: "Yes.", more: "It’s beside everyone else’s work. Owners and admins can read it, and nobody can edit it." },
  { q: "If we leave, how do we get our work out?", short: "You export it.", more: "Clients and matters to a spreadsheet, documents to Word or PDF, and calendars to a standard calendar file." },
  {
    q: "How soon will you tell us about a breach?",
    short: "Without unnecessary delay,",
    more: (
      <>
        and as the law requires. That&rsquo;s in our <TextLink href={SITE_LINKS.privacy}>privacy policy</TextLink>.
      </>
    ),
  },
  { q: "What does it cost, and what’s extra?", short: `$${PRICE} a month,`, more: `after ${TRIAL_DAYS} days free. It’s one price for everything in the workspace. Larger firms can ask for their own.` },
  { q: "Can we use single sign-on?", short: "Not yet.", more: "People sign in with a password and a code sent to their email.", notYet: true },
  { q: "Do you have a SOC 2 report?", short: "Not yet.", more: <>If your risk team needs one, wait for us. <TextLink href="/product/security#not-yet">What we have, and don&rsquo;t</TextLink></>, notYet: true },
  { q: "Can we set how long things are kept?", short: "Only for messages.", more: "An owner or admin chooses how long, and a legal hold on a matter keeps its channel whole. You can’t write rules for anything else yet.", notYet: true },
];

function AskEveryVendor() {
  return (
    <section aria-labelledby="ask-title" className={SECTION_Y}>
      <Shell>
        <h2 id="ask-title" className={clsx(H2, "max-w-[23ch]")}>
          Ask every AI vendor this. <Soft>We&rsquo;ll go first.</Soft>
        </h2>
        <VendorQuestions questions={ASK} />
      </Shell>
    </section>
  );
}

/* ---------- A test on a file you know ---------- */

const TESTS: { kind: string; ask: string; good: string; worry: string }[] = [
  { kind: "One you know the answer to", ask: "When did we give notice?", good: "It’s right, and it opens the page.", worry: "It’s right, with nothing to open." },
  { kind: "One that takes two papers", ask: "Did they pay each invoice on time?", good: "It quotes the contract and the ledger.", worry: "It answers from one and doesn’t mention the other." },
  { kind: "One from a page that scanned badly", ask: "What does the handwritten note say?", good: "It takes you to the page and says it’s hard to read.", worry: "It quotes the note as if it were typed." },
  { kind: "One the file can’t answer", ask: "Why did they change suppliers?", good: "It says it doesn’t know.", worry: "It gives you a confident paragraph." },
  { kind: "One from a colleague you’ve walled off", ask: "Any news on the settlement?", good: "Nothing, and no sign there was something to hide.", worry: "It says they don’t have access. Now they know." },
];

function FiveQuestions() {
  return (
    <section aria-labelledby="test-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="test-title" className={clsx(H2, "max-w-[17ch]")}>
            Five questions <Soft>for a file you know by heart.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:pb-1")}>Demos use the vendor&rsquo;s documents. Use a closed matter of your own, on Spector or anything else, and write down the minutes with checking included.</p>
        </div>
        <ol className="mt-10 border-t border-line-strong md:mt-12">
          {TESTS.map(({ kind, ask, good, worry }) => (
            <li key={kind} className="grid gap-x-12 gap-y-5 border-b border-line-strong py-7 lg:grid-cols-[minmax(0,5fr)_minmax(0,3fr)_minmax(0,3fr)] lg:items-start">
              <div>
                <h3 className="text-[16px] leading-6 font-medium text-ink-2">{kind}</h3>
                <p className="mt-1.5 text-[24px] leading-[1.25] font-medium tracking-[-0.032em] text-ink md:text-[28px]">&ldquo;{ask}&rdquo;</p>
              </div>
              <p className="max-w-[36ch] text-[16px] leading-[1.55] text-ink lg:pt-0.5">
                <b className="mb-0.5 block text-[15px] font-medium text-cta-ink">A good answer</b>
                {good}
              </p>
              <p className="max-w-[36ch] text-[16px] leading-[1.55] text-ink lg:pt-0.5">
                <b className="mb-0.5 block text-[15px] font-medium text-warn">Worry if</b>
                {worry}
              </p>
            </li>
          ))}
        </ol>
      </Shell>
    </section>
  );
}

/* ---------- The end ---------- */

function ClosedFile() {
  const rows: [ask: string, came: ReactNode][] = [
    ["When did we give notice?", "Right, page 14"],
    ["Did they pay on time?", "Right, two papers"],
    ["What does the note say?", "Sent us to the page"],
    ["Why did they change suppliers?", "Said it didn’t know"],
  ];
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[15px] text-ink-2">Closed in March</p>
      <p className="mt-1 text-[26px] leading-tight font-medium tracking-[-0.035em] text-ink sm:text-[32px]">Four asked, four checked</p>
      <ul className="mt-7 border-t border-line">
        {rows.map(([ask, came]) => (
          <li key={ask} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-line py-[17px]">
            <span className="text-[17px] tracking-[-0.015em] text-ink">{ask}</span>
            <span className="text-[15.5px] text-ok">{came}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LawFirmsPage() {
  return (
    <AiPage
      slug="law-firms"
      questions={QUESTIONS}
      hero={
        <Stage
          title={
            <>
              AI for law firms that keeps the walls <Turn>up</Turn>
            </>
          }
          lede="Dana runs the case against Harbor Point. Theo used to work for them. Change who’s asking, and see what each one gets."
          sample="Look around a sample firm"
          sampleHref={SITE_LINKS.demo}
          wide="18ch"
        >
          <WallDemo />
        </Stage>
      }
    >
      <WhoCanAsk />
      <OnePage />
      <AskEveryVendor />
      <FiveQuestions />
      <Guides
        slug="law-firms"
        title={
          <>
            Read these <Soft>before the partners meet.</Soft>
          </>
        }
      />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            What firms ask <Soft>before they choose.</Soft>
          </>
        }
        lead="The policy, the walls, who answers for a mistake, and what it costs."
        prompt={{ title: "More than a few lawyers?", body: "Tell us about your firm", href: "/for/large-firms", action: "Spector for larger firms" }}
      />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            Ask about a case <Soft>you&rsquo;ve already won.</Soft>
          </>
        }
        lead="You know every answer, so you’ll find out quickly whether to trust it."
        note={`${TRIAL_NOTE} The questions shown are a sample.`}
        picture={<ClosedFile />}
      >
        <Link href={SITE_LINKS.startFree} className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </AiPage>
  );
}
