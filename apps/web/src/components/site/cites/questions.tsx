import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import { Pen } from "./pen";

/** Also the questions search engines are given (cites-page.tsx). */
export const CITES_QUESTIONS = [
  {
    q: "How do I check whether a case is real?",
    a: "Find the volume, turn to the page and read whose case it is. This page does that for you. If another case is printed there, search for yours by name before you call it made up: some cases are listed under a second name.",
  },
  {
    q: "Does “right” mean I can cite it?",
    a: "No. It means the case is printed on that page. Open the opinion, make sure it says what you say it does, and run it through your citator.",
  },
  {
    q: "Which volumes can it open?",
    a: "Federal and state reports scanned by Harvard, up to about 2019. For a newer volume it checks that the court, the volume and the year fit together, and links to the page so you can look.",
  },
  {
    q: "Do you see my brief?",
    a: "No. Your browser reads the brief and finds the citations. It asks us for whole volumes, such as volume 925 of F.3d, and does the comparing itself.",
  },
  {
    q: "Why does it doubt a citation I know is right?",
    a: "Harvard’s lists miss a case now and then, and a few names and dates are off. When the list can’t settle it, you get a question and a link instead of a yes or no.",
  },
  {
    q: "What about statutes, Westlaw numbers and PDFs?",
    a: "It checks cases only. A Westlaw or Lexis number isn’t a page in a book, so look that one up by name. For a PDF, select the text, copy it and paste it in.",
  },
] as const;

export function CitesQuestions() {
  return (
    <section id="questions" aria-labelledby="questions-title" className={clsx("scroll-mt-16", SECTION_Y)}>
      <Shell>
        <h2 id="questions-title" className={clsx(H2, "max-w-[18ch]")}>
          What it can tell you, <Soft>and what it can&rsquo;t.</Soft>
        </h2>
        <dl className="mt-10 grid gap-x-14 gap-y-9 border-t border-line-strong pt-9 md:grid-cols-2 lg:grid-cols-3 lg:gap-y-11">
          {CITES_QUESTIONS.map(({ q, a }) => (
            <div key={q}>
              <dt className="text-[17.5px] leading-6 font-semibold tracking-[-0.012em] text-pretty text-ink">{q}</dt>
              <dd className="mt-2 text-[16px] leading-[1.6] text-pretty text-ink-2">{a}</dd>
            </div>
          ))}
        </dl>
        <p className="cites-credit mt-10 text-[14.5px] leading-6 text-muted">
          The volumes come from Harvard Law School&rsquo;s <a href="https://case.law/">Caselaw Access Project</a>, and the list of series from <a href="https://free.law/">Free Law Project</a> (
          <a href="/site/cites/reporters-db-license.txt">license</a>). Neither one is part of Spector.
        </p>
      </Shell>
    </section>
  );
}

/** The brief from the four questions, put right: it cites the case that replaced Quill. */
function Corrected() {
  return (
    <div className="cites-done">
      <p>
        A state can tax an activity that has a &ldquo;substantial nexus&rdquo; with it. <i>Complete Auto Transit, Inc. v. Brady</i>, 430 U.S. 274, 279 (1977).
        <Pen stroke="tick" className="cites-done-tick" />
      </p>
      <p>
        The seller doesn&rsquo;t need a building there. <i>South Dakota v. Wayfair, Inc.</i>, 585 U.S. 162 (2018).
        <Pen stroke="tick" className="cites-done-tick" />
      </p>
      <p>
        It&rsquo;s enough that it &ldquo;avails itself of the substantial privilege of carrying on business&rdquo; in the state. <i>Polar Tankers, Inc. v. City of Valdez</i>, 557 U.S. 1, 11 (2009).
        <Pen stroke="tick" className="cites-done-tick" />
      </p>
    </div>
  );
}

export function CitesClosing() {
  return (
    <ClosingCard
      titleId="end-title"
      title={
        <>
          Check the next one <Soft>before you file it.</Soft>
        </>
      }
      lead={<>Bring the draft into Spector. It compares each quotation with the opinion and shows you the passage.</>}
      note={`${TRIAL_NOTE} The brief shown is a sample.`}
      picture={<Corrected />}
    >
      <Link href={SITE_LINKS.startFree} className={siteButton("primary", "mt-8")}>
        {START_TRIAL}
      </Link>
    </ClosingCard>
  );
}
