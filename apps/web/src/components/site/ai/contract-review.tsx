import { clsx } from "clsx";
import Link from "next/link";
import { Fragment } from "react";
import { docsFor } from "@/components/try/data/docs";
import { docText } from "@/components/try/markup";
import { openArticles } from "../blog/library";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import type { PageQuestion } from "../product/pages";
import { Turn } from "../product/shell";
import { FaqSection } from "../sections";
import { TextLink } from "../text-link";
import { ContractDemo } from "./contract-demo";
import { CONTRACTS, SAMPLE_DAY } from "./contract-samples";
import { DealTable } from "./deal-table";
import { QuoteCheck } from "./quote-check";
import { AiPage, BeforeYouAttach, Guides, PRICE_ANSWER, WhenOut } from "./shell";
import { Stage } from "./stage";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Can AI review a contract?",
    a: "It can do a careful first read: find the clauses that matter, say why, and quote them. It can’t know what your client will accept, and it can misread a clause it quotes correctly. Let it do the first read, and do the second yourself.",
  },
  {
    q: "How does Spector check its own contract review?",
    a: "Ordinary code looks for every quote in your contract, word for word, before the answer shows. A quote that isn’t there, or is shorter than four words, is thrown out, and the point it supported is marked “Not from the record”.",
  },
  {
    q: "Will it redline the contract for me?",
    a: "Not the whole contract. Spector tells you what it would change and where. In Docs, select a passage and ask for a rewrite, and it goes in as a suggestion for someone to accept or turn down.",
  },
  {
    q: "Does it work inside Microsoft Word?",
    a: "No, there’s no Word add-in. You attach a Word file or PDF to a question, or open the Word file in Spector’s own editor and download it as Word again. Tracked changes don’t come across, so keep your original.",
  },
  {
    q: "Which files can I attach?",
    a: "A PDF, a Word file, plain text or a photo of a page, up to 4 MB. File a bigger PDF in the matter’s records and ask about it there.",
  },
  {
    q: "Is my client’s contract used to train AI?",
    a: "No. We don’t use your work to train AI models. The passages Spector needs for an answer do go to AI model providers, so check that your client’s terms allow it.",
  },
  { q: "What does it cost?", a: PRICE_ANSWER },
];

const WORK: [string, string][] = [
  ["Reads the whole contract you attach, and answers the question you asked", "Knowing what this client can live with"],
  ["Puts the worst problem first, with the clause it’s in", "Reading that clause yourself before you rely on it"],
  ["Looks for what you didn’t ask about, such as a renewal date", "Deciding which points are worth the argument"],
  ["Explains a clause in plain words", "Making the edits, and sending them"],
];

function WhoDoesWhat() {
  return (
    <section aria-labelledby="who-title" className={SECTION_Y}>
      <Shell>
        <h2 id="who-title" className={clsx(H2, "max-w-[20ch]")}>
          What contract review AI does here, <Soft>and what stays yours.</Soft>
        </h2>
        <div className="mt-11 grid grid-cols-1 gap-x-16 md:grid-cols-2">
          <p className="border-b-2 border-cta pb-3 text-[17px] font-medium text-cta-ink">Spector</p>
          <p className="border-b-2 border-[#14284a] pb-3 text-[17px] font-medium text-ink max-md:hidden">You</p>
          {WORK.map(([it, you]) => (
            <Fragment key={it}>
              <p className="border-line-strong pt-5 text-[19px] leading-[1.4] tracking-[-0.02em] text-ink md:border-b md:pb-5">{it}</p>
              <p className="border-b border-line-strong pt-2 pb-5 text-[19px] leading-[1.4] tracking-[-0.02em] text-ink-2 md:pt-5">
                <span className="text-[15px] text-muted md:sr-only">You: </span>
                {you}
              </p>
            </Fragment>
          ))}
        </div>
        <WhenOut href="/blog/how-to-use-ai-for-contract-review">
          <p className="mt-6 text-[16px] text-ink-2">
            For the steps in order, read <TextLink href="/blog/how-to-use-ai-for-contract-review">how to use AI for contract review</TextLink>.
          </p>
        </WhenOut>
      </Shell>
    </section>
  );
}

function WhatChanged() {
  const rows: [string, string, string][] = [
    ["Rent each January", "Any amount", "Up to 3%"],
    ["Roof and structure", "Tenant pays", "Landlord pays"],
    ["Notice before renewal", "180 days", "90 days"],
    ["Late payment", "5 days to fix", "15 days to fix"],
  ];
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[15px] text-ink-2">Pier 4 lease, second draft</p>
      <p className="mt-1 text-[26px] leading-tight font-medium tracking-[-0.035em] text-ink sm:text-[32px]">What the tenant asked for</p>
      <ul className="mt-7 border-t border-line">
        {rows.map(([what, was, now]) => (
          <li key={what} className="border-b border-line py-4">
            <span className="block text-[14px] text-muted">{what}</span>
            <span className="mt-0.5 block text-[17px] tracking-[-0.015em]">
              <s className="text-muted decoration-[#9aa6b8]">{was}</s> <b className="ml-2 font-medium text-ink">{now}</b>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export async function ContractReviewPage() {
  const clauses = (await openArticles()).open.includes("clauses");
  const all = docsFor(SAMPLE_DAY);
  const docs = Object.fromEntries(CONTRACTS.map((c) => [c.doc, all.find((d) => d.id === c.doc)!.body]));
  return (
    <AiPage
      slug="contract-review"
      questions={QUESTIONS}
      hero={
        <Stage
          title={
            <>
              AI contract review that shows you the <Turn>clause</Turn>
            </>
          }
          lede="Attach a contract and ask what’s wrong with it. The answer comes first, and every point opens the words it rests on."
          sample="Look around a sample firm"
          sampleHref={SITE_LINKS.demo}
          wide="15ch"
        >
          <ContractDemo docs={docs} />
        </Stage>
      }
    >
      <QuoteCheck lease={docText(docs.pier4lease!)} />
      <WhoDoesWhat />
      <DealTable />
      <BeforeYouAttach />
      <Guides
        slug="contract-review"
        title={
          clauses ? (
            <>
              The clauses <Soft>worth a second read.</Soft>
            </>
          ) : (
            <>
              Read these <Soft>before you redline.</Soft>
            </>
          )
        }
      />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>rely on it.</Soft>
          </>
        }
        lead="What it can read, how it checks itself, and where it stops."
        prompt={{ title: "Have a contract open?", body: "Ask about it", href: SITE_LINKS.startFree, action: START_TRIAL }}
      />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            What&rsquo;s in the one <Soft>on your desk?</Soft>
          </>
        }
        lead="Attach it, ask what’s wrong with it, and read the clauses it points to."
        note={`${TRIAL_NOTE} The lease shown is a sample.`}
        picture={<WhatChanged />}
      >
        <Link href={SITE_LINKS.startFree} className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </AiPage>
  );
}
