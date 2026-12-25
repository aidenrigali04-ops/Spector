"use client";

import { clsx } from "clsx";
import { useState } from "react";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";

/* A solo's org chart: every box is the same person. Press one to see what Spector takes from it, and what it doesn't. */

const JOBS = [
  { job: "Receptionist", takes: "Your website’s form asks the first questions, and people book from the hours you’re open.", keeps: "You decide who to call back." },
  { job: "Conflicts clerk", takes: "Every new name is searched against everyone you’ve represented or opposed.", keeps: "You read what it found and clear the matter." },
  { job: "Paralegal", takes: "It drafts the engagement letter, finds the clause, and summarizes 200 pages with the page numbers.", keeps: "You read the draft before anyone else does." },
  { job: "Cite checker", takes: "Each case in your brief is looked up, opened, and compared with what you wrote.", keeps: "You still run your citator, and you sign." },
  { job: "Docket clerk", takes: "Deadlines are counted from the day that starts the clock, with reminders at 7, 3 and 1 days.", keeps: "You enter the rule’s count and check for holidays." },
  { job: "Bookkeeper", takes: "The timer’s hours and your expenses go onto an invoice at the rate you agreed.", keeps: "You approve it, send it and take the payment." },
];

export function OrgChart() {
  const [at, setAt] = useState(3);
  const j = JOBS[at]!;
  return (
    <section aria-labelledby="org-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <h2 id="org-title" className={clsx(H2, "max-w-[14ch]")}>
            Your org chart <Soft>is one name, seven times.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[42ch] lg:pb-1")}>You went to law school for one of these jobs. Press the others to see how much of each one you can put down.</p>
        </div>
        <div className="mt-12 flex flex-col items-center md:mt-16">
          <div className="rounded-lg bg-[#14284a] px-10 py-5 text-center text-white">
            <span className="block text-[26px] leading-tight font-medium tracking-[-0.035em] sm:text-[32px]">You</span>
            <span className="text-[15px]">Lawyer</span>
          </div>
          <span aria-hidden="true" className="h-9 w-0.5 bg-[#b9c8e6]" />
          <ul className="grid w-full grid-cols-2 gap-x-3 gap-y-3 md:grid-cols-3 lg:grid-cols-6 lg:gap-y-0">
            {JOBS.map((x, i) => (
              <li key={x.job} className="relative lg:pt-9">
                {/* The branch from the trunk to this box. */}
                <span aria-hidden="true" className={clsx("absolute top-0 h-0.5 bg-[#b9c8e6] max-lg:hidden", i === 0 ? "-right-1.5 left-1/2" : i === JOBS.length - 1 ? "right-1/2 -left-1.5" : "-inset-x-1.5")} />
                <span aria-hidden="true" className="absolute top-0 left-1/2 h-9 w-0.5 bg-[#b9c8e6] max-lg:hidden" />
                <button
                  type="button"
                  aria-pressed={i === at}
                  onClick={() => setAt(i)}
                  className={clsx(
                    "h-[96px] w-full rounded-lg px-3 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta",
                    i === at ? "bg-cta text-white" : "site-lift bg-paper text-ink hover:bg-[#f8faff]",
                  )}
                >
                  <span className="block text-[20px] leading-7 font-medium tracking-[-0.03em]">You</span>
                  <span className={clsx("text-[14.5px]", i === at ? "text-white" : "text-ink-2")}>{x.job}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div aria-live="polite" className="mt-10 grid gap-x-16 gap-y-6 lg:min-h-[150px] lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
          <p className="text-[24px] leading-[1.3] font-medium tracking-[-0.03em] text-pretty text-ink md:text-[32px]">{j.takes}</p>
          <p className="border-l-2 border-cta pl-5 text-[17px] leading-7 text-ink-2 lg:self-start">
            <b className="block font-medium text-ink">Still yours</b>
            {j.keeps}
          </p>
        </div>
      </Shell>
    </section>
  );
}
