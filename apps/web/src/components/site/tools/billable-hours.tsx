import { clsx } from "clsx";
import Link from "next/link";
import { ArticleLink, GuideRow, SitePage, WhenOut } from "../ai/shell";
import { Stage } from "../ai/stage";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import type { PageQuestion } from "../product/pages";
import { FaqSection } from "../sections";
import { SourceLink, TextLink } from "../text-link";
import { Calculator } from "./calculator";
import { clock, START, tenths, whole, workOut } from "./hours";
import { OnPace } from "./on-pace";
import { HoursPlanProvider } from "./plan";
import { Sooner } from "./sooner";
import { TOOLS, toolJsonLd } from "./tools";
import { Worth } from "./worth";
import "./tools.css";

const YALE = "https://law.yale.edu/sites/default/files/area/department/cdo/document/billable_hour.pdf";
const CLIO_2026 = "https://legaltech.ca/2026/10/26/clio-legal-trends-report-projects-record-gain-in-lawyers-billable-time/";

const at = (target: number) => workOut({ ...START, target });

const QUESTIONS: PageQuestion[] = [
  {
    q: "How many billable hours is normal for a lawyer?",
    a: "Yale Law School’s career office puts most stated targets between 1,700 and 2,300 a year. Smaller firms often ask for fewer. Ask how a firm counts pro bono, training and write-offs, because the same number can mean different things.",
  },
  {
    q: "How many hours a day is 1,800 billable hours?",
    a: `About ${tenths(at(1800).bill)} on each of 235 working days, which is 47 weeks of five days. If 75% of your time at work is billable, that takes ${tenths(at(1800).atWork)} hours at work.`,
  },
  {
    q: "How many hours a day is 2,000 billable hours?",
    a: `About ${tenths(at(2000).bill)} over the same 235 days, or ${tenths(at(2000).atWork)} at work. Starting at 8:30 AM, you’d go home at ${clock(at(2000).leave)}.`,
  },
  {
    q: "What counts as a billable hour?",
    a: "Time on a client’s matter that the client has agreed to pay for, such as calls, research, drafting and court. Training, marketing, sending invoices and most admin isn’t.",
  },
  {
    q: "What’s the difference between utilization and realization?",
    a: "Utilization is the share of your working day that you record as billable. Realization is the share of that recorded time that reaches an invoice after write-downs.",
  },
  {
    q: "What is a good utilization rate for a lawyer?",
    a: "Clio projects an average of 42% for 2026 among the firms that use it, or about 3.4 billable hours in an eight-hour day. A lawyer with an 1,800-hour target needs far more than that.",
  },
  {
    q: "Is anything I type saved?",
    a: "The sums are done in your browser. Your numbers go into the page’s address, so you can bookmark them or send them to someone. The hours you’ve recorded so far stay out of it.",
  },
];

const TARGETS = [1600, 1700, 1800, 1900, 2000, 2100, 2200, 2300];

function CommonTargets() {
  return (
    <section aria-labelledby="targets-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="targets-title" className={clsx(H2, "max-w-[18ch]")}>
            Annual targets, <Soft>as an ordinary day.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:pb-1")}>For 47 weeks of five days, starting at 8:30, with 75% of the time at work billable.</p>
        </div>
        <div tabIndex={0} role="region" aria-label="Annual targets as an ordinary day" className="mt-10 overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cta md:mt-12">
          <table className="w-full min-w-[560px] border-collapse text-left tabular-nums">
            <thead>
              <tr className="border-b-2 border-[#14284a] text-[15px] text-ink">
                {["Target", "A day", "A week", "A month", "At work each day", "Home at"].map((h) => (
                  <th key={h} scope="col" className="pb-3 pr-4 font-medium last:pr-0">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="text-[17px] text-ink">
              {TARGETS.map((t) => {
                const d = at(t);
                return (
                  <tr key={t} className="border-b border-line-strong">
                    <th scope="row" className="py-[15px] pr-4 text-[20px] font-medium tracking-[-0.03em]">
                      {whole(t)}
                    </th>
                    <td className="pr-4">{tenths(d.bill)}</td>
                    <td className="pr-4">{tenths(d.bill * START.days)}</td>
                    <td className="pr-4">{whole(t / 12)}</td>
                    <td className="pr-4">{tenths(d.atWork)}</td>
                    <td className="font-medium text-cta-ink">{clock(d.leave)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-14 grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]">
          <h3 className="text-[26px] leading-[1.2] font-medium tracking-[-0.035em] text-ink md:text-[30px]">How to calculate billable hours a day</h3>
          <div>
            <ol className="border-t border-line-strong">
              {[
                ["Count your working days.", "(52 − weeks off) × days a week", "(52 − 5) × 5 = 235"],
                ["Divide the target by them.", "Target ÷ working days", `1,800 ÷ 235 = ${tenths(at(1800).bill)} billable`],
                ["Divide by the share of your day you can bill.", "Billable hours ÷ utilization", `${tenths(at(1800).bill)} ÷ 75% = ${tenths(at(1800).atWork)} at work`],
              ].map(([what, how, ours]) => (
                <li key={what} className="grid gap-x-8 gap-y-1 border-b border-line-strong py-4 sm:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
                  <span className="text-[17px] leading-[1.45] font-medium tracking-[-0.015em] text-ink">{what}</span>
                  <span className="text-[16px] leading-[1.6] text-ink-2">
                    {how}
                    <span className="block text-ink tabular-nums">{ours}</span>
                  </span>
                </li>
              ))}
            </ol>
            <p className="mt-6 max-w-[68ch] text-[16px] leading-[1.65] text-ink-2">
              The 47 weeks and the 75% come from <SourceLink href={YALE}>Yale Law School&rsquo;s guide to the billable hour</SourceLink>, which finds 7.5 billable hours in a ten-hour day once lunch, breaks, reading and meetings are taken out. Yours may be lower. <SourceLink href={CLIO_2026}>Clio projects 42%</SourceLink> of an eight-hour day for the firms it tracks in 2026. Record time in tenths of an hour, six minutes each, and keep it the day you do it.
              <WhenOut href="/templates/attorney-timesheet">
                {" "}
                There&rsquo;s a chart in our <TextLink href="/templates/attorney-timesheet">attorney timesheet</TextLink>.
              </WhenOut>
            </p>
          </div>
        </div>
      </Shell>
    </section>
  );
}

function TodaySoFar() {
  const rows: [string, string, string][] = [
    ["Call with Ada Okafor", "Okafor site claim", "0.3"],
    ["Read the site report", "Okafor site claim", "1.4"],
    ["Answered Jordan’s email", "Ellis lease dispute", "0.2"],
    ["Marked up the reply brief", "Ellis lease dispute", "2.6"],
  ];
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[15px] text-ink-2">Tuesday, by two o&rsquo;clock</p>
      <p className="mt-1 text-[26px] leading-tight font-medium tracking-[-0.035em] text-ink sm:text-[32px]">4.5 hours, all written down</p>
      <ul className="mt-7 border-t border-line">
        {rows.map(([what, on, h]) => (
          <li key={what} className="flex items-baseline justify-between gap-4 border-b border-line py-[15px]">
            <span>
              <b className="block text-[16.5px] font-medium tracking-[-0.015em] text-ink">{what}</b>
              <span className="text-[14.5px] text-ink-2">{on}</span>
            </span>
            <span className="text-[17px] text-ink tabular-nums">{h}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BillableHoursPage() {
  return (
    <HoursPlanProvider>
      <SitePage
        jsonLd={toolJsonLd("billable-hours", QUESTIONS)}
        hero={
          <Stage
            title={
              <>
                Lawyer billable hours calculator<span className="sr-only">: </span>
                <span className="mt-4 block text-[24px] leading-[1.25] font-medium tracking-[-0.03em] sm:text-[28px]">How to hit your annual target without burnout</span>
              </>
            }
            lede="A target is easy to agree to in January. Put yours in and see what it asks of an ordinary Tuesday."
            wide="17ch"
          >
            <Calculator />
          </Stage>
        }
      >
        <Sooner />
        <Worth rate={<ArticleLink href="/blog/law-firm-realization-rate">realization rate</ArticleLink>} />
        <OnPace />
        <CommonTargets />
        <GuideRow
          paths={TOOLS["billable-hours"].guides}
          title={
            <>
              Fewer lost hours, <Soft>and what to charge for the rest.</Soft>
            </>
          }
        />
        <FaqSection
          questions={QUESTIONS}
          title={
            <>
              Billable hours, <Soft>answered.</Soft>
            </>
          }
          lead="What’s normal, what counts, and what a target means for a day."
          prompt={{ title: "Tired of rebuilding Friday?", body: "Time it as you go", href: "/product/invoices", action: "See how time is kept" }}
        />
        <ClosingCard
          titleId="end-title"
          title={
            <>
              Write it down <Soft>while it&rsquo;s happening.</Soft>
            </>
          }
          lead="Start a timer on the matter when the call starts. Spector keeps it in tenths, finds the right rate, and has it ready when it’s time to bill."
          note={`${TRIAL_NOTE} The day shown is a sample.`}
          picture={<TodaySoFar />}
        >
          <Link href={SITE_LINKS.startFree} className={siteButton("primary", "mt-8")}>
            {START_TRIAL}
          </Link>
        </ClosingCard>
      </SitePage>
    </HoursPlanProvider>
  );
}
