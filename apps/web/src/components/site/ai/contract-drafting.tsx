import { clsx } from "clsx";
import { Check } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { openArticles } from "../blog/library";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import type { PageQuestion } from "../product/pages";
import { Turn } from "../product/shell";
import { FaqSection } from "../sections";
import { TextLink } from "../text-link";
import { ClauseAsk } from "./clause-ask";
import { DraftDemo } from "./draft-demo";
import { AiPage, ArticleLink, BeforeYouAttach, Guides, PRICE_ANSWER } from "./shell";
import { Stage } from "./stage";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Can AI draft a contract?",
    a: "It can write a clause or a first draft that reads well. It can also leave out something that matters, or write a term your state won’t enforce, without telling you. That’s why Spector starts from your template, and writes only the parts you ask it for.",
  },
  {
    q: "Does AI fill in the names, dates and fees?",
    a: "No. They come from the client and matter in your workspace, so nothing is guessed. A field with nothing in it is listed for you, and the agreement can’t be sent until someone fills it in.",
  },
  {
    q: "Can I use my firm’s own templates?",
    a: "Yes. Save an agreement you like as a template and mark the parts that change. You can also start from one of Spector’s, and keep your own clauses in the library beside it.",
  },
  {
    q: "Will it write a whole document in Docs?",
    a: "Yes, a first draft. You get an outline to change, then the document a section at a time. Each paragraph stays marked until someone at your firm has read it.",
  },
  {
    q: "Is it ethical to draft contracts with AI?",
    a: "Yes, when you stay responsible for the work. The ABA’s Formal Opinion 512 asks lawyers to understand a tool’s limits, protect client confidences and review what it produces. Your state may have its own guidance.",
  },
  { q: "What does it cost?", a: PRICE_ANSWER },
];

const STEPS: [string, string][] = [
  ["Pick a template", "Your firm’s, or one of ours."],
  ["Say who it’s for", "The client and matter fill in the fields."],
  ["Add a clause", "Search your library, and click or drag it in."],
  ["Ask about it", "Spector reads the draft and says what’s missing."],
  ["Get it approved", "Nothing goes out until a person at your firm says so."],
  ["Have it signed", "On any phone, with no account. The signed copy files itself on the matter."],
];

function OneDraft() {
  return (
    <section aria-labelledby="steps-title" className={SECTION_Y}>
      <Shell>
        <h2 id="steps-title" className={clsx(H2, "max-w-[18ch]")}>
          From a template <Soft>to a signature.</Soft>
        </h2>
        <div className="mt-10 grid items-start gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
          <ol className="border-t border-line-strong">
            {STEPS.map(([t, d]) => (
              <li key={t} className="border-b border-line-strong py-[15px]">
                <b className="block text-[18px] leading-6 font-medium tracking-[-0.02em] text-ink">{t}</b>
                <span className="block text-[15.5px] leading-6 text-ink-2">{d}</span>
              </li>
            ))}
          </ol>
          <figure>
            {/* eslint-disable-next-line @next/next/no-img-element -- a picture of the app, already sized. */}
            <img src="/site/shots/agreement.webp" alt="An engagement letter in Spector, waiting for approval, with its terms and signing order beside it." width={1656} height={1000} loading="lazy" className="site-lift w-full rounded-xl" />
            <figcaption className="mt-3 text-[13px] text-muted">The sample firm&rsquo;s engagement letter, waiting for a partner.</figcaption>
          </figure>
        </div>
        <p className="mt-6 text-[16px] text-ink-2">
          See <TextLink href="/product/agreements">Agreements</TextLink> for signing, certificates and what a client sees.
        </p>
      </Shell>
    </section>
  );
}

const ASK: { q: string; why: string; us: ReactNode }[] = [
  { q: "Where do the names and numbers come from?", why: "A model can write a wrong fee as smoothly as a right one.", us: "Your client and matter records. They aren’t generated." },
  { q: "Does it start from our own forms?", why: "Your forms hold decisions you’ve already made.", us: "Yes. Save any agreement as a template, and any passage as a clause." },
  {
    q: "Will it redline the other side’s draft?",
    why: "Many tools do this inside Word, and it’s worth paying for if you do it daily.",
    us: (
      <>
        No. You make suggested edits yourself. For AI redlines in Word, start with <ArticleLink href="/compare/spellbook-ai-pricing">Spellbook</ArticleLink>.
      </>
    ),
  },
  { q: "What happens to a Word file?", why: "Numbering and tracked changes are where files break.", us: "It opens and downloads as Word. Tracked changes don’t come in, and suggestions don’t go out." },
  { q: "Who can send it?", why: "A draft that leaves early can’t be taken back.", us: "Nobody, until a person at your firm approves it." },
];

function SoftwareQuestions() {
  return (
    <section aria-labelledby="software-title" className={SECTION_Y}>
      <Shell>
        <h2 id="software-title" className={clsx(H2, "max-w-[24ch]")}>
          Choosing AI contract drafting software? <Soft>Ask these five, us included.</Soft>
        </h2>
        <dl className="mt-10 border-t border-line-strong">
          {ASK.map(({ q, why, us }) => (
            <div key={q} className="grid gap-x-12 gap-y-2 border-b border-line-strong py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <dt>
                <span className="block text-[20px] leading-[1.3] font-medium tracking-[-0.025em] text-ink">{q}</span>
                <span className="mt-1.5 block max-w-[46ch] text-[15.5px] leading-6 text-ink-2">{why}</span>
              </dt>
              <dd className="text-[17px] leading-[1.55] text-ink">
                <span className="mb-0.5 block text-[14px] text-muted">Spector</span>
                {us}
              </dd>
            </div>
          ))}
        </dl>
      </Shell>
    </section>
  );
}

function Signed() {
  const rows: [string, string][] = [
    ["Every field filled", "Client, scope, rate and deposit"],
    ["Approved", "Dana Okafor, 9:12 AM"],
    ["Signed by Marisol Dean", "On a phone, 12:40 PM"],
    ["Signed by Dana Okafor", "1:05 PM"],
    ["Filed on the matter", "With its certificate"],
  ];
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[15px] text-ink-2">Dean security deposit</p>
      <p className="mt-1 text-[26px] leading-tight font-medium tracking-[-0.035em] text-ink sm:text-[32px]">Engagement letter</p>
      <ul className="mt-7 border-t border-line">
        {rows.map(([what, how]) => (
          <li key={what} className="flex gap-3.5 border-b border-line py-[13px]">
            <Check className="mt-1 size-4.5 shrink-0 text-ok-mark" aria-hidden="true" />
            <span>
              <b className="block text-[17px] leading-6 font-medium tracking-[-0.015em] text-ink">{what}</b>
              <span className="block text-[14.5px] text-ink-2">{how}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export async function ContractDraftingPage() {
  const templates = (await openArticles()).in("templates").length;
  return (
    <AiPage
      slug="contract-drafting"
      questions={QUESTIONS}
      hero={
        <Stage
          title={
            <>
              AI contract drafting, from words you already <Turn>trust</Turn>
            </>
          }
          lede="Your template sets the wording and your matter fills in the facts. Spector writes the clause you don’t have, and tells you what’s missing."
          sample="Look around a sample firm"
          sampleHref={SITE_LINKS.demo}
          wide="16ch"
        >
          <DraftDemo />
        </Stage>
      }
    >
      <ClauseAsk />
      <OneDraft />
      <SoftwareQuestions />
      <BeforeYouAttach />
      <Guides
        slug="contract-drafting"
        title={
          templates ? (
            <>
              No template yet? <Soft>Take one of ours.</Soft>
            </>
          ) : (
            <>
              Read these <Soft>before you draft.</Soft>
            </>
          )
        }
        more={templates ? { href: "/blog/templates", label: `All ${templates} free templates` } : undefined}
      />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>let it write.</Soft>
          </>
        }
        lead="What it writes, what it won’t guess, and who has the last word."
        prompt={{ title: "Have a letter to send?", body: "Make it a template", href: SITE_LINKS.startFree, action: START_TRIAL }}
      />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            What do you write <Soft>every single week?</Soft>
          </>
        }
        lead="Save it as a template once. The next one fills itself in and waits for you to read it."
        note={`${TRIAL_NOTE} The letter shown is a sample.`}
        picture={<Signed />}
      >
        <Link href={SITE_LINKS.startFree} className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </AiPage>
  );
}
