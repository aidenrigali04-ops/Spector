"use client";

import { clsx } from "clsx";
import { useId, useState, useSyncExternalStore } from "react";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { clock, pace, tenths, whole, workOut } from "./hours";
import { useHoursPlan } from "./plan";

const never = () => () => {};
/** The visitor's own date. The server doesn't know it, so it draws none. */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** A year already under way: where the target says you'd be by now, and what each day left has to be. */
export function OnPace() {
  const [p] = useHoursPlan();
  const now = useSyncExternalStore(never, today, () => "");
  const [picked, setPicked] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const on = picked ?? now;
  const hours = Number.parseFloat(typed);
  const known = Number.isFinite(hours);
  const s = pace(p, known ? hours : 0, on);
  const { record, bill } = workOut(p);
  const id = useId();
  const box = "mt-1.5 block h-13 w-full rounded-md border border-line-strong bg-white px-3.5 text-[18px] font-medium tracking-[-0.02em] text-ink tabular-nums placeholder:font-normal placeholder:text-[#8a94a6] focus-visible:border-cta focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-cta";
  const gap = s ? Math.abs(s.ahead) : 0;
  const days = Math.round(gap / bill);
  const done = known && hours >= record;
  const tooFar = !!s && s.bill / (p.share / 100) > 24 - p.start / 60;

  return (
    <section aria-labelledby="pace-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="pace-title" className={clsx(H2, "max-w-[17ch]")}>
            Already into the year? <Soft>See where you stand.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[42ch] lg:pb-1")}>For a target that runs from January to December. It takes your weeks off as spread evenly, so allow for a vacation you&rsquo;ve saved.</p>
        </div>
        <div className="site-card mt-10 rounded-xl px-5 py-7 sm:px-10 sm:py-10 md:mt-12">
          <div className="grid gap-5 sm:grid-cols-2 lg:max-w-[620px]">
            <label className="text-[15px] font-medium text-ink" htmlFor={`${id}-h`}>
              Hours you&rsquo;ve recorded
              <input id={`${id}-h`} inputMode="decimal" autoComplete="off" placeholder="0" value={typed} onChange={(e) => setTyped(e.target.value.replace(/[^\d.]/g, "").slice(0, 7))} className={box} />
            </label>
            <label className="text-[15px] font-medium text-ink" htmlFor={`${id}-d`}>
              Up to
              <input id={`${id}-d`} type="date" value={on} onChange={(e) => setPicked(e.target.value)} className={box} />
            </label>
          </div>
          <div className="mt-14 mb-9" aria-hidden="true">
            <div className="relative">
              <span className="block h-12 overflow-hidden rounded-[4px] bg-[#e6ecf5]">
                <span className="block h-full bg-cta transition-[width] duration-300 ease-out motion-reduce:transition-none" style={{ width: `${Math.min(100, ((known ? hours : 0) / record) * 100)}%` }} />
              </span>
              {s ? (
                <span className="absolute -top-3 bottom-0 w-[3px] bg-[#14284a] transition-[left] duration-300 motion-reduce:transition-none" style={{ left: `calc(${Math.min(100, (s.expected / record) * 100)}% - 3px)` }}>
                  <span className={clsx("absolute bottom-full mb-1 text-[14px] whitespace-nowrap text-ink", s.expected / record > 0.5 ? "right-0" : "left-0")}>On pace: {whole(s.expected)}</span>
                </span>
              ) : null}
            </div>
            <p className="mt-2.5 flex justify-between text-[14px] text-ink-2">
              <span>0</span>
              <span>{whole(record)} hours</span>
            </p>
          </div>
          <div aria-live="polite" className="flex flex-col gap-x-14 gap-y-3 md:flex-row md:items-baseline">
            {!s || !known ? (
              <p className="max-w-[56ch] text-[18px] leading-[1.6] text-ink-2">{s ? `By this date an even pace would have you at ${whole(s.expected)} hours. Type in yours to see what’s left.` : "Pick a date and type in your hours."}</p>
            ) : done ? (
              <p className="max-w-[56ch] text-[22px] leading-[1.45] font-medium tracking-[-0.025em] text-ink">You&rsquo;re there. Every hour from here is over the target.</p>
            ) : (
              <>
                <p className="shrink-0 text-[52px] leading-none font-medium tracking-[-0.035em] text-ink md:text-[72px]">
                  {tenths(s.bill)}
                  <span className="ml-3 text-[19px] tracking-[-0.02em] text-ink-2">a day from here</span>
                </p>
                <p className="max-w-[48ch] text-[17px] leading-[1.6] text-ink-2">
                  {gap < bill ? "You’re on pace. " : `You’re ${whole(gap)} hours ${s.ahead < 0 ? "behind" : "ahead"}, about ${days} ${days === 1 ? "day’s" : "days’"} billing. `}
                  {tooFar ? "That’s more than a day holds. Raise it now, while there’s time to agree on something else." : `You’d go home at ${clock(s.leave)}, with ${whole(s.daysLeft)} working ${Math.round(s.daysLeft) === 1 ? "day" : "days"} left.`}
                </p>
              </>
            )}
          </div>
        </div>
      </Shell>
    </section>
  );
}
