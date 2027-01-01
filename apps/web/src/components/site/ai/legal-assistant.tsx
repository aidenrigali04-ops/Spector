import { clsx } from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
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
import { AssistantDemo } from "./assistant-demo";
import { AiPage, BeforeYouAttach, Guides, PRICE_ANSWER } from "./shell";
import { Stage } from "./stage";

const QUESTIONS: PageQuestion[] = [
  {
    q: "What is an AI legal assistant?",
    a: "Software you ask in plain words that helps with legal work: finding cases, reading documents, and writing first drafts. A good one shows where each point came from, so you can check it. It isn’t a lawyer, and what it tells you isn’t legal advice.",
  },
  {
    q: "How is Spector different from ChatGPT?",
    a: "ChatGPT can read a file you upload and search the web. Spector works inside the matter: it reads the fact sheet, the records and your notes, and it only shows what the person asking may see. Then code looks up each case and compares each quote with your file before you see them.",
  },
  {
    q: "Can it make up a case?",
    a: "Any AI model can. That’s why Spector looks up every case it names, and marks one it can’t find as Not found. It also looks for signs that a case was overruled, but it isn’t a citator and can miss them. Read each case before you cite it.",
  },
  {
    q: "Will it replace my paralegal?",
    a: "No. It can find the page and write the first version. It can’t call a clerk, settle what a blurred record says, or notice that a client sounds worried. Your paralegal gets the search done faster and keeps the judgment.",
  },
  {
    q: "Can it read everything in my firm?",
    a: "No, and that’s deliberate. It reads as the person asking, so a matter they can’t open stays out of the answer. Name a client or a matter and it reads their dates, tasks, agreements and notes too. It can’t read your invoices, your messages or your email yet.",
  },
  {
    q: "Can someone without a lawyer use it for legal advice?",
    a: "No. Spector is made for law firms, and it can’t tell you what to do about your own case. For that, talk to a lawyer licensed in your state.",
  },
  { q: "What does it cost?", a: PRICE_ANSWER },
];

const LABELS: { label: ReactNode; name: string; did: string; you: string }[] = [
  { label: <Mark status={{ kind: "verified", word: "Verified" }}>on a quote</Mark>, name: "Verified, on a quote", did: "Found those words in your file, in that order.", you: "Open them, and read what’s around them." },
  { label: <Mark status={{ kind: "verified", word: "Verified" }}>on a case</Mark>, name: "Verified, on a case", did: "Looked the case up and found nothing wrong with the citation.", you: "Read the case before you cite it." },
  { label: <Mark status={{ kind: "review", word: "Needs review" }} />, name: "Needs review", did: "Saw something a person should look at, such as a page number.", you: "Look, and settle it yourself." },
  { label: <Mark status={{ kind: "not_found", word: "Not found" }} />, name: "Not found", did: "Looked for the case and found nothing under that citation.", you: "Leave it out until you’ve found it somewhere else." },
  { label: "Not from the record", name: "Not from the record", did: "Has nothing it read that backs this point.", you: "Treat it as a lead, not a fact." },
  { label: "General answer, not checked against sources", name: "General answer", did: "Wrote from general knowledge, with no document open.", you: "Fine for an email. Keep it out of a filing." },
  { label: "Written from Lease amendment, not checked against it", name: "Written from a document", did: "Wrote the email or letter you asked for from that document.", you: "Read it beside the document before you send it." },
];

function Mark({ status, children }: { status: ResultStatus; children?: ReactNode }) {
  return (
    <span className="flex flex-wrap items-center gap-2.5">
      <ResultBadge status={status} /> {children}
    </span>
  );
}

function ReadTheLabel() {
  return (
    <section aria-labelledby="labels-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="labels-title" className={clsx(H2, "max-w-[13ch]")}>
            Read the label <Soft>before the answer.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:pb-1")}>Every point says what stands behind it, in one of these seven ways. The label tells you how much of the checking is left to you.</p>
        </div>
        <table className="mt-10 w-full border-collapse text-left max-md:block">
          <thead className="max-md:sr-only">
            <tr className="border-b-2 border-[#14284a] text-[15px] text-ink">
              <th scope="col" className="w-[30%] pb-3 font-medium">
                You see
              </th>
              <th scope="col" className="w-[38%] pb-3 font-medium">
                Spector
              </th>
              <th scope="col" className="pb-3 font-medium">
                You
              </th>
            </tr>
          </thead>
          <tbody className="max-md:block">
            {LABELS.map(({ label, name, did, you }) => (
              <tr key={name} className="border-b border-line-strong align-top max-md:block max-md:py-5">
                <th scope="row" className="py-[18px] pr-8 text-[15.5px] leading-6 font-medium text-ink max-md:block max-md:p-0">
                  {label}
                </th>
                <td className="py-[18px] pr-8 text-[17px] leading-6 tracking-[-0.01em] text-ink-2 max-md:block max-md:p-0 max-md:pt-2.5">{did}</td>
                <td className="py-[18px] text-[17px] leading-6 tracking-[-0.01em] text-ink max-md:block max-md:p-0 max-md:pt-1">{you}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-6 text-[16px] text-ink-2">
          See the six checks run on a real citation on <TextLink href="/product/verify">Verify</TextLink>.
        </p>
      </Shell>
    </section>
  );
}

const ANSWERS: [string, string][] = [
  ["What does this lease say about late rent?", "From the file you attach"],
  ["When did the client first mention the fall?", "From the matter’s records, with the page"],
  ["What did Jordan tell us about storage?", "From your notes on the client"],
  ["What’s coming up on the Ellis matter?", "From that matter’s calendar and tasks"],
  ["Is there a case that says silence isn’t consent?", "From case law, with each case looked up"],
  ["Explain indemnity to a client in two sentences.", "A general answer, and it says so"],
];
const NOT_YET: [string, string][] = [
  ["What’s due this week?", "Your calendar shows it. Chat reads the dates of a client or matter you name, but not your whole week yet."],
  ["Who hasn’t paid us?", "Invoices shows it. Chat can’t read those yet."],
  ["Find the lease in my email.", "Connections to other apps are still to come."],
  ["Is this statute still in force?", "It checks cases. Statutes and rules aren’t checked yet."],
  ["Send that letter for me.", "It never sends anything. A person does."],
];

function WhatToAsk() {
  const list = (title: string, rows: [string, string][], good: boolean) => (
    <div>
      <h3 className={clsx("border-b-2 pb-3 text-[17px] font-medium", good ? "border-cta text-cta-ink" : "border-line-strong text-ink-2")}>{title}</h3>
      <ul>
        {rows.map(([q, a]) => (
          <li key={q} className="border-b border-line-strong py-[17px]">
            <span className={clsx("block text-[19px] leading-[1.35] tracking-[-0.02em]", good ? "text-ink" : "text-ink-2")}>&ldquo;{q}&rdquo;</span>
            <span className={clsx("mt-1 block text-[15px]", good ? "text-ink-2" : "text-ink")}>{a}</span>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <section aria-labelledby="ask-title" className={SECTION_Y}>
      <Shell>
        <h2 id="ask-title" className={clsx(H2, "max-w-[20ch]")}>
          What to ask it, <Soft>and what it can&rsquo;t answer yet.</Soft>
        </h2>
        <div className="mt-11 grid gap-x-16 gap-y-12 md:grid-cols-2">
          {list("Ask it", ANSWERS, true)}
          {list("Not yet", NOT_YET, false)}
        </div>
      </Shell>
    </section>
  );
}

const JOBS: [job: string, spector: string, paralegal: string, lawyer: string][] = [
  ["Research a point", "Finds cases and looks each one up", "Pulls the opinions and files them", "Reads them and chooses what to cite"],
  ["Read the records", "Finds the pages that answer a question", "Settles the pages it couldn’t read", "Decides what they prove"],
  ["Write a first draft", "Writes something to work from", "Checks the names, dates and exhibits", "Edits it, approves it and signs it"],
  ["Keep the dates", "Reminds the team before each one", "Enters them from the order", "Has a second person confirm the count"],
  ["Talk to the client", "Doesn’t", "Takes the call and updates the file", "Gives the advice"],
];

function BesideYourParalegal() {
  return (
    <section aria-labelledby="jobs-title" className={SECTION_Y}>
      <Shell>
        <h2 id="jobs-title" className={clsx(H2, "max-w-[19ch]")}>
          An AI legal assistant works <Soft>beside your paralegal.</Soft>
        </h2>
        <table className="mt-10 w-full border-collapse text-left max-md:block">
          <thead className="max-md:sr-only">
            <tr className="border-b-2 border-[#14284a] text-[15px] text-ink">
              <th scope="col" className="w-[19%] pb-3 font-medium">
                The job
              </th>
              <th scope="col" className="w-[27%] pb-3 font-medium text-cta-ink">
                Spector
              </th>
              <th scope="col" className="w-[27%] pb-3 font-medium">
                Paralegal
              </th>
              <th scope="col" className="pb-3 font-medium">
                Lawyer
              </th>
            </tr>
          </thead>
          <tbody className="max-md:block">
            {JOBS.map(([job, spector, paralegal, lawyer]) => (
              <tr key={job} className="border-b border-line-strong align-top max-md:block max-md:py-5">
                <th scope="row" className="py-[18px] pr-6 text-[17px] leading-6 font-medium tracking-[-0.015em] text-ink max-md:block max-md:p-0 max-md:text-[19px]">
                  {job}
                </th>
                {(
                  [
                    ["Spector", spector],
                    ["Paralegal", paralegal],
                    ["Lawyer", lawyer],
                  ] as const
                ).map(([who, what]) => (
                  <td key={who} className="py-[18px] pr-6 text-[16px] leading-6 text-ink-2 max-md:flex max-md:gap-3 max-md:p-0 max-md:pt-2">
                    <span className={clsx("w-[84px] shrink-0 text-[15px] md:hidden", who === "Spector" ? "text-cta-ink" : "text-ink")} aria-hidden="true">
                      {who}
                    </span>
                    {what}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-6 max-w-[74ch] text-[16px] leading-[1.65] text-ink-2">
          A lawyer answers for all three columns. The ABA&rsquo;s Formal Opinion 512{" "}
          <SourceLink href="https://businesslawtoday.org/2024/10/aba-ethics-opinion-generative-ai-offers-useful-framework/">applies the duty to supervise</SourceLink> to AI as well as to staff.
        </p>
      </Shell>
    </section>
  );
}

function ThisMorning() {
  const rows: [string, ReactNode][] = [
    ["Did the lease renew in June?", <Mark key="a" status={{ kind: "verified", word: "Verified" }}>From the document</Mark>],
    ["Can the inspector testify as an expert?", <Mark key="b" status={{ kind: "verified", word: "Verified" }}>Daubert, 509 U.S. 579</Mark>],
    ["Who signed for the last delivery?", "From the fact sheet"],
    ["Write to Jordan about Thursday", "General answer, not checked against sources"],
  ];
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[15px] text-ink-2">Bellhaven v. Coastline Freight</p>
      <p className="mt-1 text-[26px] leading-tight font-medium tracking-[-0.035em] text-ink sm:text-[32px]">Asked this morning</p>
      <ul className="mt-7 border-t border-line">
        {rows.map(([q, from]) => (
          <li key={q} className="border-b border-line py-4">
            <span className="block text-[17px] leading-6 tracking-[-0.015em] text-ink">{q}</span>
            <span className="mt-1.5 block text-[14px] text-ink-2">{from}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LegalAssistantPage() {
  return (
    <AiPage
      slug="legal-assistant"
      questions={QUESTIONS}
      hero={
        <Stage
          title={
            <>
              An AI legal assistant that shows its <Turn>sources</Turn>
            </>
          }
          lede="It answers from your files and case law, shows where each point came from, and says so when it couldn’t check one."
          sample="Look around a sample firm"
          sampleHref={SITE_LINKS.demo}
          wide="14ch"
        >
          <AssistantDemo />
        </Stage>
      }
    >
      <ReadTheLabel />
      <WhatToAsk />
      <BesideYourParalegal />
      <BeforeYouAttach />
      <Guides
        slug="legal-assistant"
        title={
          <>
            Compare the tools, <Soft>then put one to work.</Soft>
          </>
        }
      />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>ask it anything.</Soft>
          </>
        }
        lead="What it is, what it can’t do, and how it keeps itself honest."
        prompt={{ title: "Have a question already?", body: "Ask it on a real matter", href: SITE_LINKS.startFree, action: START_TRIAL }}
      />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            What would you ask <Soft>about your own matter?</Soft>
          </>
        }
        lead="Open one, attach a file, and ask. Then press the source, and see if it earned your trust."
        note={`${TRIAL_NOTE} The matter shown is a sample.`}
        picture={<ThisMorning />}
      >
        <Link href={SITE_LINKS.startFree} className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </AiPage>
  );
}
