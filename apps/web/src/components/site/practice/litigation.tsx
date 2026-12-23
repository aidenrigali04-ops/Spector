import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import { H1, HERO_LEDE, MoreOfSpector, ProductPage, Turn } from "../product/shell";
import type { PageQuestion } from "../product/pages";
import { FaqSection } from "../sections";
import { Clouds } from "../sky";
import { exampleOf, findTemplate, sheetOf } from "../templates/catalog";
import { firstPage } from "../templates/first-pages";
import { Counted, DaysHero, ServedOn } from "./first-days";
import { OneCaption, type Paper } from "./one-caption";
import { Questions } from "./questions";
import "../templates/templates.css";
import "./litigation.css";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Does Spector know my court’s rules?",
    a: "Not yet. You type the count a rule gives you, and Spector counts the calendar days, moves a last day off a weekend and marks the date as pending until a second attorney confirms it. It doesn’t know court holidays. The federal count on this page does, and it’s free to use.",
  },
  {
    q: "What if the judge moves a date?",
    a: "Enter the dates the new order changes, and you see each one old beside new. They’re approved together, so none is left behind, and the old dates stay on the record.",
  },
  {
    q: "Can I file from Spector?",
    a: "No. Write the paper in Docs, check what it cites in Verify, save it as a Word file and file it through your court’s own system.",
  },
  {
    q: "Will it check the cases I cite?",
    a: "Yes. Verify looks up every case in your brief: that it exists, that the name and court are right, that the quotation is word for word and on the page you gave. It isn’t a citator, so keep using yours for good-law checks.",
  },
  {
    q: "Do I have to move every case at once?",
    a: "No. Start with one. Your calendar and your client list can come over from a file when you’re ready.",
  },
];

function Hero() {
  return (
    <section aria-labelledby="page-title" className="lit-hero">
      <Clouds name="pricing" className="lit-sky" />
      <Shell>
        <DaysHero>
          <h1 id="page-title" className={H1}>
            Litigation software that counts the <Turn>days</Turn>
          </h1>
          <p className={clsx(HERO_LEDE, "mt-5 max-w-[30rem]")}>Say when your client was served and see the first 90 days of a federal case. Then run the whole case in one workspace.</p>
        </DaysHero>
      </Shell>
      <Clouds name="pricing-front" className="lit-bank" />
    </section>
  );
}

function HowCounted() {
  return (
    <section aria-labelledby="counted-title" className={SECTION_Y}>
      <Shell>
        <h2 id="counted-title" className={clsx(H2, "max-w-[18ch]")}>
          Every date, <Soft>and how it was counted.</Soft>
        </h2>
        <Counted />
        <p className={clsx(LEDE, "mt-6 max-w-[72ch] text-[15px]!")}>
          Shaded days are weekends and federal holidays. A judge’s order, a local rule or a waiver of service can change any of these, and the federal government has 60 days to answer, so check them before you rely on one. In your workspace you type the count, and a date stays marked as pending until a second
          attorney confirms it.
        </p>
      </Shell>
    </section>
  );
}

function TwentyFive() {
  return (
    <section aria-labelledby="ask-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="ask-title" className={clsx(H2, "max-w-[17ch]")}>
            They get 25 questions. <Soft>See which still need you.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[42ch] lg:pb-1")}>
            <a href="https://www.law.cornell.edu/rules/frcp/rule_33" target="_blank" rel="noreferrer" className="text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta">
              Rule 33<span className="sr-only"> (opens in a new tab)</span>
            </a>{" "}
            lets each side ask 25, and gives the other 30 days. Your workspace keeps each one with its answer, every earlier version, who has it and when it&rsquo;s due.
          </p>
        </div>
        <Questions />
        <SampleNote>Harborline Foods v. Coldstream Logistics is a made-up case.</SampleNote>
      </Shell>
    </section>
  );
}

/** What a defendant's lawyer writes in those 90 days, from the template library. */
const OURS = { lawyer: "Daniel Cho", client: "the defendant", who: "d" };
const PEOPLE = "Tia Mercer, night supervisor at Coldstream, reachable through its lawyers: the freezer log.\nTom Ruiz, operations manager at Coldstream, reachable through its lawyers: the repair and the delivery.";
const PAPERS: Paper[] = (
  [
    ["notice-of-appearance", "Notice of appearance", "The first thing you file", { client: "Defendant Coldstream Logistics, LLC" }],
    ["answer", "Answer", "answer", {}],
    ["discovery-plan", "Joint discovery plan", "plan", { who: "Amelia Ortiz for the plaintiff, and Daniel Cho for the defendant" }],
    ["initial-disclosures", "Initial disclosures", "disclosures", { people: PEOPLE }],
    ["interrogatories", "Your own 25 questions", "Once you’ve met", {}],
  ] as const
).map(([slug, name, when, own]) => {
  const t = findTemplate(slug)!;
  return { slug, name, when, first: firstPage(t, 620, { ...exampleOf(sheetOf(t)), ...OURS, ...own }) };
});

function FivePapers() {
  return (
    <section aria-labelledby="cap-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="cap-title" className={clsx(H2, "max-w-[17ch]")}>
            Type the caption once. <Soft>It&rsquo;s on all five papers.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[42ch] lg:pb-1")}>
            Five free templates for the first 90 days. Open one, and the court and the names are already on it.{" "}
            <Link href="/legal-templates/court" className="text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta">
              See all the court papers
            </Link>
          </p>
        </div>
        <OneCaption papers={PAPERS} />
      </Shell>
    </section>
  );
}

/** The case as the court's own list tells it. */
const DOCKET = [
  ["6/11/2027", "1", "Complaint against Coldstream Logistics, LLC, with a demand for a jury. Filed by Harborline Foods, Inc."],
  ["6/14/2027", "2", "Summons issued as to Coldstream Logistics, LLC."],
  ["6/17/2027", "3", "Summons returned. Coldstream Logistics, LLC served on 6/14/2027, answer due 7/6/2027."],
  ["6/21/2027", "4", "Notice of appearance by Daniel Cho for Coldstream Logistics, LLC."],
  ["7/6/2027", "5", "Answer to complaint by Coldstream Logistics, LLC."],
  ["8/31/2027", "6", "Joint discovery plan under Rule 26(f)."],
] as const;

function Docket() {
  return (
    <div className="lit-docket">
      <p>U.S. District Court, Southern District of New York</p>
      <p>Civil docket for case 1:27-cv-00412</p>
      <table>
        <thead>
          <tr>
            <th scope="col">Filed</th>
            <th scope="col">No.</th>
            <th scope="col">What was filed</th>
          </tr>
        </thead>
        <tbody>
          {DOCKET.map(([on, no, text]) => (
            <tr key={no}>
              <td>{on}</td>
              <td>{no}</td>
              <td>{text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LitigationPage() {
  return (
    <ServedOn>
      <ProductPage slug="litigation" questions={QUESTIONS} hero={<Hero />}>
        <HowCounted />
        <TwentyFive />
        <FivePapers />
        <FaqSection
          questions={QUESTIONS}
          title={
            <>
              Before you <Soft>bring a case in</Soft>
            </>
          }
          lead="What it does in a lawsuit, and what it leaves to you."
        />
        <MoreOfSpector current="litigation" />
        <ClosingCard
          titleId="closing-title"
          title={
            <>
              Bring the case <Soft>that keeps you up.</Soft>
            </>
          }
          lead="Open one matter, put its dates in and hand out the first tasks. The rest of your cases can wait."
          note={TRIAL_NOTE}
          picture={<Docket />}
        >
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href={SITE_LINKS.startFree} className={siteButton("primary")}>
              {START_TRIAL}
            </Link>
            <Link href="/try/matters" className={siteButton("secondary")}>
              Open a sample case
            </Link>
          </div>
        </ClosingCard>
      </ProductPage>
    </ServedOn>
  );
}
