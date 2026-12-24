import { clsx } from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import type { PageQuestion } from "../product/pages";
import { Turn } from "../product/shell";
import { FaqSection } from "../sections";
import { SourceLink, TextLink } from "../text-link";
import { PageCheck } from "./page-check";
import { RecordsDemo } from "./records-demo";
import { MATTER, OUT, PAGES, READABLE, RECORDS } from "./records-sample";
import { AiPage, BeforeYouAttach, Guides, PRICE_ANSWER, WhenOut } from "./shell";
import { Stage } from "./stage";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Can AI review legal documents?",
    a: "Yes, as a first pass. It finds the pages that answer a question and quotes them. It can misread a bad scan, and it can miss a page. That’s why Spector shows you the page behind each point, and says how many pages it looked at.",
  },
  {
    q: "What does a full review do that a question doesn’t?",
    a: "A question reads the six pages closest to it. A full review goes through every page and records what happened to each: read, or left out with a reason. It doesn’t draw conclusions from the pages yet. You still ask the questions.",
  },
  {
    q: "What happens with scans, faxes and handwriting?",
    a: "Each page is labelled: read, needs review, unreadable, blank or duplicate. Nothing quoted from a page that needs review is marked Verified until someone at your firm compares it with the image.",
  },
  {
    q: "How big a file can it take?",
    a: "Each PDF in a matter’s records can be up to 200 MB. A file you attach to a single question can be up to 4 MB.",
  },
  {
    q: "Is it eDiscovery software?",
    a: "No. It doesn’t collect mailboxes, redact, stamp page numbers or build a privilege log. It’s for reading a file you already have and proving what you read.",
  },
  {
    q: "Can I put medical records in it?",
    a: "If you represent the patient, HIPAA usually doesn’t apply to your firm, though your duty of confidentiality does. If you represent a hospital, a doctor or an insurer, you’d need a business associate agreement with us first. Talk to us before you load anything.",
  },
  { q: "What does it cost?", a: PRICE_ANSWER },
];

const WAYS: { name: string; how: string; rows: [string, string][]; line: string }[] = [
  {
    name: "Ask a question",
    how: "Reads the six pages closest to it.",
    rows: [
      ["Good for", "Finding a date, a name or a finding, with the page behind it"],
      ["Can’t tell you", "That something isn’t there"],
    ],
    line: `Focused search: quoted 6 pages of ${READABLE} readable on this matter.`,
  },
  {
    name: "Review all records",
    how: "Goes through every page, in order.",
    rows: [
      ["Good for", "Showing that no page was skipped, and why any were left out"],
      ["Can’t tell you", "What it all means. It draws no conclusions yet"],
    ],
    line: `Every page accounted for: ${READABLE} pages read, ${OUT} pages excluded.`,
  },
];

function SearchIsNotReview() {
  return (
    <section aria-labelledby="ways-title" className={SECTION_Y}>
      <Shell>
        <h2 id="ways-title" className={clsx(H2, "max-w-[17ch]")}>
          Searching a file <Soft>isn&rsquo;t reviewing it.</Soft>
        </h2>
        <div className="mt-11 grid gap-x-16 gap-y-12 md:grid-cols-2">
          {WAYS.map(({ name, how, rows, line }, i) => (
            <div key={name} className="flex flex-col">
              <div className={clsx("border-b-2 pb-4", i ? "border-cta" : "border-[#14284a]")}>
                <h3 className={clsx("text-[24px] leading-[1.2] font-medium tracking-[-0.03em]", i ? "text-cta-ink" : "text-ink")}>{name}</h3>
                <p className="mt-1 text-[16px] text-ink-2">{how}</p>
              </div>
              <dl className="flex-1">
                {rows.map(([t, d]) => (
                  <div key={t} className="border-b border-line-strong py-[17px]">
                    <dt className="text-[14.5px] text-ink-2">{t}</dt>
                    <dd className="mt-0.5 text-[19px] leading-[1.4] tracking-[-0.02em] text-ink">{d}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-5 text-[15px] leading-6 text-ink-2">
                <span className="block text-ink">What you&rsquo;ll see under it</span>
                {line}
              </p>
            </div>
          ))}
        </div>
        <p className="mt-9 max-w-[76ch] text-[16px] leading-[1.65] text-ink-2">
          The difference matters when you sign. In federal court, a lawyer&rsquo;s signature on a discovery response certifies{" "}
          <SourceLink href="https://www.law.cornell.edu/rules/frcp/rule_26">a reasonable inquiry</SourceLink>, and a search that came up empty may not be one.
        </p>
      </Shell>
    </section>
  );
}

const NEXT: { title: string; body: string; link: [href: string, label: string] }[] = [
  { title: "Keep the fact", body: "Spector offers the facts in an answer. Add the ones you accept, and they go on the matter’s fact sheet for the next question to use.", link: ["/product/matters", "See a matter"] },
  { title: "Fill in a review table", body: "One row for each document and one column for each question. Your team answers, and every answer links to its page.", link: ["/features/ai-contract-review#table-title", "See one filled in"] },
  { title: "Answer the request", body: "The discovery register keeps each request with its deadline, your objections and what you produced for it.", link: ["/blog/request-for-production-of-documents", "How to respond to a request"] },
];

function ThenWhat() {
  return (
    <section aria-labelledby="next-title" className={SECTION_Y}>
      <Shell>
        <h2 id="next-title" className={clsx(H2, "max-w-[16ch]")}>
          Found the page? <Soft>Put it to use.</Soft>
        </h2>
        <ul className="mt-10 grid gap-x-12 md:grid-cols-3">
          {NEXT.map(({ title, body, link: [href, label] }) => (
            <li key={title} className="flex flex-col border-t border-line-strong py-6">
              <h3 className="text-[21px] leading-[1.25] font-medium tracking-[-0.028em] text-ink">{title}</h3>
              <p className="mt-2.5 mb-4 max-w-[40ch] text-[16px] leading-[1.6] text-ink-2">{body}</p>
              <p className="mt-auto text-[15px]">
                <WhenOut href={href}>
                  <TextLink href={href}>{label}</TextLink>
                </WhenOut>
              </p>
            </li>
          ))}
        </ul>
      </Shell>
    </section>
  );
}

const ENOUGH = ["The file is medical records, a personnel file or one side’s exhibits", "A few people will read it, and they know the case", "You want an answer with the page behind it", "You need to show that nobody skipped a page"];
const BIGGER = ["You’re collecting mailboxes, phones or shared drives", "Reviewers will tag thousands of documents for privilege", "You have to redact, number and produce them in a set format", "You may have to explain a sampling method to a judge"];

function WhenItIsBigger() {
  const list = (title: string, items: string[], ours: boolean) => (
    <div>
      <h3 className={clsx("border-b-2 pb-3 text-[17px] font-medium", ours ? "border-cta text-cta-ink" : "border-[#14284a] text-ink")}>{title}</h3>
      <ul>
        {items.map((i) => (
          <li key={i} className="border-b border-line-strong py-[17px] text-[18px] leading-[1.4] tracking-[-0.02em] text-ink">
            {i}
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <section aria-labelledby="bigger-title" className={SECTION_Y}>
      <Shell>
        <h2 id="bigger-title" className={clsx(H2, "max-w-[20ch]")}>
          When you need <Soft>eDiscovery software instead.</Soft>
        </h2>
        <div className="mt-11 grid gap-x-16 gap-y-12 md:grid-cols-2">
          {list("Spector is enough", ENOUGH, true)}
          {list("Buy an eDiscovery platform", BIGGER, false)}
        </div>
        <p className="mt-6 max-w-[74ch] text-[16px] leading-[1.65] text-ink-2">Relativity, Everlaw and DISCO are built for that second list. If you need one for a single case, ask whether they’ll price it that way.</p>
      </Shell>
    </section>
  );
}

function AllAccountedFor() {
  const why = (out: Record<number, string>) => {
    const n = Object.values(out).reduce<Record<string, number>>((c, r) => ({ ...c, [r]: (c[r] ?? 0) + 1 }), {});
    return Object.entries(n).map(([r, c]) => `${c} ${r === "Duplicate" ? (c === 1 ? "copy" : "copies") : r.toLowerCase()}`).join(", ");
  };
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[15px] text-ink-2">{MATTER}</p>
      <p className="mt-1 text-[26px] leading-tight font-medium tracking-[-0.035em] text-ink sm:text-[32px]">Every page accounted for</p>
      <dl className="mt-7 border-t border-line">
        {RECORDS.map((f): [string, number, ReactNode] => [f.name, f.pages, `${f.pages - Object.keys(f.out).length} read, ${why(f.out)}`]).map(([name, pages, how]) => (
          <div key={name} className="flex items-baseline justify-between gap-4 border-b border-line py-4">
            <dt className="text-[17px] tracking-[-0.015em] text-ink">
              {name}
              <span className="mt-0.5 block text-[14px] tracking-normal text-ink-2">{how}</span>
            </dt>
            <dd className="text-[17px] text-ink tabular-nums">{pages}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 py-4">
          <dt className="text-[17px] font-medium text-ink">All pages</dt>
          <dd className="text-[22px] font-medium tracking-[-0.03em] text-ink tabular-nums">{PAGES}</dd>
        </div>
      </dl>
    </div>
  );
}

export function DocumentReviewPage() {
  return (
    <AiPage
      slug="document-review"
      questions={QUESTIONS}
      hero={
        <Stage
          title={
            <>
              AI legal document review that accounts for every <Turn>page</Turn>
            </>
          }
          lede="Ask what’s in the file and see the page that says so. Ask what isn’t, and the answer is held until every page has been read."
          sample="Look around a sample firm"
          sampleHref={SITE_LINKS.demo}
          wide="21ch"
        >
          <RecordsDemo />
        </Stage>
      }
    >
      <SearchIsNotReview />
      <PageCheck />
      <ThenWhat />
      <WhenItIsBigger />
      <BeforeYouAttach />
      <Guides
        slug="document-review"
        title={
          <>
            Before and after <Soft>the review.</Soft>
          </>
        }
      />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>load the file.</Soft>
          </>
        }
        lead="What it reads, what it leaves out, and what it leaves to you."
        prompt={{ title: "Have a box of records?", body: "Load the first PDF", href: SITE_LINKS.startFree, action: START_TRIAL }}
      />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            Which page <Soft>did nobody read?</Soft>
          </>
        }
        lead="Load the records on one matter, run a full review, and see what was left out."
        note={`${TRIAL_NOTE} The records shown are a sample.`}
        picture={<AllAccountedFor />}
      >
        <Link href={SITE_LINKS.startFree} className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </AiPage>
  );
}
