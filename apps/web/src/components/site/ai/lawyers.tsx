import { clsx } from "clsx";
import Link from "next/link";
import { ResultBadge } from "@/components/results/result-badge";
import type { ResultStatus } from "@/components/results/results";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import type { PageQuestion } from "../product/pages";
import { Turn } from "../product/shell";
import { FaqSection } from "../sections";
import { SourceLink, TextLink } from "../text-link";
import { PromptShelf } from "./prompt-shelf";
import { AiPage, BeforeYouAttach, Guides, PRICE_ANSWER, WhenOut } from "./shell";
import { SpotTheFake } from "./spot-the-fake";
import { Stage } from "./stage";

const ABA = "https://businesslawtoday.org/2024/10/aba-ethics-opinion-generative-ai-offers-useful-framework/";
const RULE_11 = "https://www.law.cornell.edu/rules/frcp/rule_11";
const SB_574 = "https://www.wilmerhale.com/en/insights/blogs/wilmerhale-privacy-and-cybersecurity-law/20261020-california-adopts-law-to-impose-new-guardrails-on-attorneys-and-arbitrators-use-of-ai";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Can lawyers use AI?",
    a: "Yes. The ABA’s Formal Opinion 512 permits it and applies the duties you already have: competence, confidentiality, honesty to the court, supervision and reasonable fees. Some states and some judges ask for more, so check yours.",
  },
  {
    q: "What is the best AI for lawyers?",
    a: "The one that shows the source behind each point, keeps your client’s information out of training, and suits the work you do most. A litigator needs citations checked. A deal lawyer may care more about redlines in Word. Try two on a file you already know.",
  },
  {
    q: "Is there a free AI for lawyers?",
    a: "Free general assistants can explain and draft, but a personal account is the wrong place for client information. Spector is free for 7 days with no card, then $195 a month.",
  },
  {
    q: "Do I have to tell the court I used AI?",
    a: "Sometimes. Some judges ask for it in a standing order. In California, a law that applies from January 1, 2027 requires it for documents submitted to a court. Look up the rule before each filing.",
  },
  {
    q: "Do I have to tell my client?",
    a: "Before client information goes into a tool that learns from what you type, get informed consent. For other tools it depends on the work and the fee. A sentence in your engagement letter covers most of it.",
  },
  {
    q: "Will AI replace lawyers?",
    a: "It’s taking over some of the reading and first drafts. It can’t sign a filing, stand up in court or lose a license, so someone who can still has to answer for the work.",
  },
  { q: "What does Spector cost?", a: PRICE_ANSWER },
];

const TASKS: [task: string, check: string][] = [
  ["Find the termination clause", "Read the clause it opens"],
  ["Explain a clause to a client", "You already know what it means"],
  ["List every date in a contract", "Read the contract once, with the list beside you"],
  ["Build a timeline from the records", "Open each page it cites"],
  ["Find cases on a point", "Read every case, start to finish"],
  ["Say whether a case is still good law", "Run it through a citator"],
  ["Predict what this judge will do", "You can’t, so don’t rely on it"],
];

function StartWhereYouCanCheck() {
  return (
    <section aria-labelledby="tasks-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="tasks-title" className={clsx(H2, "max-w-[16ch]")}>
            Start with work <Soft>you can check.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:pb-1")}>Before you hand a task to AI, ask how long it would take you to find out it got it wrong.</p>
        </div>
        <div className="mt-10 grid grid-cols-[18px_minmax(0,1fr)] gap-x-6 sm:grid-cols-[18px_minmax(0,1fr)] sm:gap-x-9">
          <div aria-hidden="true" className="check-scale" />
          <div>
            <p className="pb-3 text-[15px] text-cta-ink">Checked in seconds</p>
            <ol className="border-t border-line-strong">
              {TASKS.map(([task, check]) => (
                <li key={task} className="grid gap-x-10 border-b border-line-strong py-[17px] md:grid-cols-2 md:items-baseline">
                  <span className="text-[20px] leading-[1.35] font-medium tracking-[-0.025em] text-ink">{task}</span>
                  <span className="text-[17px] leading-[1.45] text-ink-2">{check}</span>
                </li>
              ))}
            </ol>
            <p className="pt-3 text-[15px] text-ink-2">Can&rsquo;t be checked at all</p>
          </div>
        </div>
      </Shell>
    </section>
  );
}

function NinePrompts() {
  return (
    <section aria-labelledby="prompts-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="prompts-title" className={clsx(H2, "max-w-[14ch]")}>
            Nine prompts, <Soft>one for your practice.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:pb-1")}>
            They work in Spector and in any other capable assistant. Fill in the brackets, attach the document, and keep client facts out of a personal account.
          </p>
        </div>
        <PromptShelf />
        <WhenOut href="/blog/ai-prompts-for-lawyers">
          <p className="mt-6 text-[16px] text-ink-2">
            There are more in <TextLink href="/blog/ai-prompts-for-lawyers">25 AI prompts for lawyers</TextLink>, with a formula for writing your own.
          </p>
        </WhenOut>
      </Shell>
    </section>
  );
}

const RULES: { duty: string; asks: string; spector: string }[] = [
  { duty: "Competence", asks: "Know what the tool gets wrong, and check its work in proportion to the risk.", spector: "Labels each point with what was checked and what wasn’t." },
  { duty: "Confidentiality", asks: "Know where the words go before you paste them. Get consent before a tool learns from them.", spector: "Doesn’t use your work to train AI models, and holds your ethical walls in chat." },
  { duty: "Honesty to the court", asks: "Read what you cite. If a mistake gets through, correct it.", spector: "Looks up every case. One it can’t find says Not found." },
  { duty: "Supervision", asks: "Give your staff a rule, train them on it, and review what they send.", spector: "Holds agreements for a lawyer’s approval, and keeps a record of who did what." },
  { duty: "Fees", asks: "Bill the time you spent, not the time you saved.", spector: "Leaves the time to you. It doesn’t guess hours." },
];

function WhatTheRulesAsk() {
  return (
    <section aria-labelledby="rules-title" className={SECTION_Y}>
      <Shell>
        <h2 id="rules-title" className={clsx(H2, "max-w-[17ch]")}>
          The tools are new. <Soft>Your duties aren&rsquo;t.</Soft>
        </h2>
        <table className="mt-10 w-full border-collapse text-left max-md:block">
          <thead className="max-md:sr-only">
            <tr className="border-b-2 border-[#14284a] text-[15px] text-ink">
              <th scope="col" className="w-[21%] pb-3 font-medium">
                The duty
              </th>
              <th scope="col" className="w-[42%] pb-3 font-medium">
                What it asks when you use AI
              </th>
              <th scope="col" className="pb-3 font-medium text-cta-ink">
                What Spector does
              </th>
            </tr>
          </thead>
          <tbody className="max-md:block">
            {RULES.map(({ duty, asks, spector }) => (
              <tr key={duty} className="border-b border-line-strong align-top max-md:block max-md:py-5">
                <th scope="row" className="py-[18px] pr-6 text-[18px] leading-6 font-medium tracking-[-0.02em] text-ink max-md:block max-md:p-0 max-md:text-[20px]">
                  {duty}
                </th>
                <td className="py-[18px] pr-10 text-[16.5px] leading-[1.5] text-ink max-md:block max-md:p-0 max-md:pt-2">{asks}</td>
                <td className="py-[18px] text-[16.5px] leading-[1.5] text-ink-2 max-md:block max-md:p-0 max-md:pt-2">
                  <span className="text-cta-ink md:hidden" aria-hidden="true">
                    Spector:{" "}
                  </span>
                  {spector}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-7 grid max-w-[1020px] gap-x-14 gap-y-4 text-[16px] leading-[1.65] text-ink-2 md:grid-cols-2">
          <p>
            The duties are the ones in the <SourceLink href={ABA}>ABA&rsquo;s Formal Opinion 512</SourceLink>. In federal court, <SourceLink href={RULE_11}>Rule 11</SourceLink> adds that signing a paper certifies its legal contentions are warranted.
          </p>
          <p>
            In California, <SourceLink href={SB_574}>Senate Bill 574</SourceLink> goes further from January 1, 2027. A lawyer has to verify each citation personally, and tell the court when AI was used on a paper.
          </p>
        </div>
      </Shell>
    </section>
  );
}

const SIZES: { who: string; start: string; link: [href: string, label: string] }[] = [
  { who: "On your own", start: "Start with first drafts and client letters. Nobody reads your work but you, so keep the source open while you read.", link: ["/for/solo-lawyers", "Spector for solo lawyers"] },
  { who: "A few lawyers", start: "Agree on one tool and one page of rules before someone picks five.", link: ["/for/small-firms", "Spector for small firms"] },
  { who: "Choosing for a firm", start: "Copy a one-page policy, and take our questions to every vendor you meet.", link: ["/ai-for-law-firms", "AI for law firms"] },
];

function WhereToStart() {
  return (
    <section aria-labelledby="sizes-title" className={SECTION_Y}>
      <Shell>
        <h2 id="sizes-title" className={clsx(H2, "max-w-[16ch]")}>
          Where to start <Soft>depends on who you answer to.</Soft>
        </h2>
        <ul className="mt-10 grid gap-x-12 md:grid-cols-3">
          {SIZES.map(({ who, start, link: [href, label] }) => (
            <li key={who} className="flex flex-col border-t border-line-strong py-6">
              <h3 className="text-[21px] leading-[1.25] font-medium tracking-[-0.028em] text-ink">{who}</h3>
              <p className="mt-2.5 mb-4 max-w-[38ch] text-[16px] leading-[1.6] text-ink-2">{start}</p>
              <p className="mt-auto text-[15px]">
                <TextLink href={href}>{label}</TextLink>
              </p>
            </li>
          ))}
        </ul>
      </Shell>
    </section>
  );
}

function BriefChecked() {
  const rows: [string, ResultStatus][] = [
    ["Daubert, 509 U.S. 579", { kind: "verified", word: "Verified" }],
    ["Tellabs, Inc., 551 U.S. at 322", { kind: "verified", word: "Verified" }],
    ["Tseng, 525 U.S. at 176", { kind: "review", word: "Needs review" }],
    ["Varghese, 925 F.3d 1339", { kind: "not_found", word: "Not found" }],
  ];
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[15px] text-ink-2">Opposition brief, page 4</p>
      <p className="mt-1 text-[26px] leading-tight font-medium tracking-[-0.035em] text-ink sm:text-[32px]">Two need a look</p>
      <ul className="mt-7 border-t border-line">
        {rows.map(([cite, status]) => (
          <li key={cite} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-line py-[17px]">
            <span className="text-[17px] tracking-[-0.015em] text-ink">{cite}</span>
            <ResultBadge status={status} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LawyersPage() {
  return (
    <AiPage
      slug="lawyers"
      questions={QUESTIONS}
      hero={
        <Stage
          title={
            <>
              AI for lawyers who sign their own <Turn>filings</Turn>
            </>
          }
          lede="It reads, drafts and finds things quickly. It also makes up cases, in perfect citation form. See if you can spot one."
          sample="Look around a sample firm"
          sampleHref={SITE_LINKS.demo}
          wide="18ch"
        >
          <SpotTheFake />
        </Stage>
      }
    >
      <StartWhereYouCanCheck />
      <NinePrompts />
      <WhatTheRulesAsk />
      <WhereToStart />
      <BeforeYouAttach />
      <Guides
        slug="lawyers"
        title={
          <>
            Read these <Soft>before you pay for one.</Soft>
          </>
        }
      />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            What lawyers <Soft>ask about AI.</Soft>
          </>
        }
        lead="What’s allowed, what to disclose, and what it can’t take off your hands."
        prompt={{ title: "Have a brief to check?", body: "Paste it in", href: SITE_LINKS.startFree, action: START_TRIAL }}
      />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            What&rsquo;s the next thing <Soft>you&rsquo;ll sign?</Soft>
          </>
        }
        lead="Paste it in first. Spector looks up every case in it before the other side does."
        note={`${TRIAL_NOTE} The brief shown is a sample.`}
        picture={<BriefChecked />}
      >
        <Link href={SITE_LINKS.startFree} className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </AiPage>
  );
}
