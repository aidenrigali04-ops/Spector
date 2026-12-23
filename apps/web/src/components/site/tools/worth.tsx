"use client";

import { clsx } from "clsx";
import type { ReactNode } from "react";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { SourceLink } from "../text-link";
import { NumberBox, Slide } from "./controls";
import { clock, whole, workOut } from "./hours";
import { useHoursPlan } from "./plan";

const CLIO = "https://clio.com/wp-content/uploads/2024/04/Legal-Trends-for-Solo-and-Small-Law-Firms-2024.pdf";

/** From the hours on a timesheet to the ones on an invoice, and which of the two a target counts. The page passes in `rate`, a link when its article is out. */
export function Worth({ rate }: { rate: ReactNode }) {
  const [p, set] = useHoursPlan();
  const d = workOut(p);
  const lost = d.record - d.invoiced;
  return (
    <section aria-labelledby="worth-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="worth-title" className={clsx(H2, "max-w-[17ch]")}>
            Some hours never <Soft>reach an invoice.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[44ch] lg:pb-1")}>
            Write-downs come off before the client sees them. What&rsquo;s left is your {rate}, and some firms count only that toward a target.
          </p>
        </div>
        <div className="mt-10 grid gap-x-16 gap-y-10 md:mt-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]">
          <div className="flex flex-col gap-7">
            <Slide
              kind="keep"
              label="Share that reaches an invoice"
              says={`${p.keep}%`}
              value={p.keep}
              onChange={(keep) => set({ keep })}
              hint={
                <>
                  Firms in <SourceLink href={CLIO}>Clio&rsquo;s data</SourceLink> invoice about 86% of their billable work.
                </>
              }
            />
            <NumberBox kind="rate" label="Your hourly rate" value={p.rate} onChange={(rate) => set({ rate })} before="$" />
            <label className="flex cursor-pointer gap-3.5 border-y border-line-strong py-4">
              <input type="checkbox" checked={p.invoiced} onChange={(e) => set({ invoiced: e.target.checked })} className="mt-0.5 size-5 shrink-0 cursor-pointer accent-cta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta" />
              <span>
                <span className="block text-[16px] leading-6 font-medium text-ink">My target counts invoiced hours</span>
                <span className="mt-0.5 block text-[14.5px] leading-[1.5] text-ink-2">Ask. Two firms with the same number can mean different things by it.</span>
              </span>
            </label>
          </div>
          <div aria-live="polite" className="flex flex-col">
            <div aria-hidden="true" className="flex h-28 gap-1 md:h-36">
              <span className="flex min-w-0 items-end rounded-[4px] bg-cta p-3 text-[14.5px] font-medium text-white transition-[width] duration-300 ease-out motion-reduce:transition-none sm:p-4" style={{ width: `${p.keep}%` }}>
                Invoiced
              </span>
              <span className="flex min-w-0 flex-1 items-end overflow-hidden rounded-[4px] bg-[#d3deef] p-3 text-[14.5px] font-medium text-[#14284a] sm:p-4">{p.keep <= 88 ? "Cut" : null}</span>
            </div>
            <dl className="mt-7 grid gap-x-10 gap-y-6 sm:grid-cols-3">
              {[
                ["Recorded in the year", `${whole(d.record)} hours`],
                ["Cut before the invoice", `${whole(lost)} hours`],
                ["Invoiced", `$${whole(d.worth)}`],
              ].map(([t, v]) => (
                <div key={t} className="flex flex-col-reverse justify-end gap-1">
                  <dt className="text-[15px] text-ink-2">{t}</dt>
                  <dd className="text-[28px] leading-tight font-medium tracking-[-0.045em] text-ink md:text-[34px]">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-7 max-w-[60ch] text-[17px] leading-[1.6] text-ink-2">
              {p.invoiced
                ? `To get ${whole(p.target)} hours onto invoices you’d record ${whole(d.record)}. That’s how the day at the top of this page ends at ${clock(d.leave)}.`
                : `Those ${whole(lost)} hours are about ${whole(lost / d.bill)} days of work nobody pays for.`}
            </p>
          </div>
        </div>
      </Shell>
    </section>
  );
}
