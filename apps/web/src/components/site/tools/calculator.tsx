"use client";

import { clsx } from "clsx";
import { Check, Link2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { siteButton } from "../buttons";
import { NumberBox, Slide } from "./controls";
import { clock, LIMITS, stretch, tenths, toQuery, whole, workOut } from "./hours";
import { useHoursPlan } from "./plan";

/** Where the drawn day starts and ends, and when a person who sleeps goes to bed. In minutes after midnight. */
const DAWN = 360;
const MIDNIGHT = 1440;
const BED = 1380;
const STARTS = Array.from({ length: (LIMITS.start.max - LIMITS.start.min) / LIMITS.start.step + 1 }, (_, i) => LIMITS.start.min + i * LIMITS.start.step);
const DAYS = [4, 5, 6, 7];
/** The hours marked under the day. A phone has room for every other one. */
const HOURS: [number, string][] = [
  [6, "6 AM"],
  [9, "9"],
  [12, "Noon"],
  [15, "3"],
  [18, "6 PM"],
  [21, "9"],
  [24, "Midnight"],
];

/** The day these hours make, from six in the morning to midnight, drawn to scale. */
function TheDay({ start, bill, atWork }: { start: number; bill: number; atWork: number }) {
  const at = (m: number) => ((Math.min(MIDNIGHT, m) - DAWN) / (MIDNIGHT - DAWN)) * 100;
  const billed = start + bill * 60;
  const leave = start + atWork * 60;
  const bars = [
    { id: "bill", from: start, to: billed, look: "bg-cta text-white", says: `${tenths(bill)} billable` },
    { id: "rest", from: billed, to: leave, look: "bg-[#b9cbff] text-[#14284a]", says: `${tenths(atWork - bill)} the rest` },
    { id: "yours", from: leave, to: BED, look: "bg-[#14284a] text-white", says: `${tenths((BED - leave) / 60)} your own` },
  ].filter((b) => b.to > b.from && b.from < MIDNIGHT);
  return (
    <div>
      <div className="relative h-24 overflow-hidden rounded-md bg-[#eef2f9] sm:h-28" aria-hidden="true">
        {bars.map((b) => {
          const wide = at(b.to) - at(b.from);
          return (
            <span key={b.id} className={clsx("absolute inset-y-0 flex items-end overflow-hidden px-1.5 pb-2 text-[13.5px] sm:px-2.5 leading-[1.25] font-medium transition-[left,width] duration-300 ease-out motion-reduce:transition-none", b.look)} style={{ left: `${at(b.from)}%`, width: `${wide}%` }}>
              {wide > 11 ? b.says : null}
            </span>
          );
        })}
      </div>
      <p aria-hidden="true" className="relative mt-2 h-5 text-[13px] text-ink-2">
        {HOURS.map(([h, l]) => (
          <span key={h} className={clsx("absolute whitespace-nowrap", h === 6 ? "" : h === 24 ? "-translate-x-full" : "-translate-x-1/2", h % 6 !== 0 && "max-sm:hidden")} style={{ left: `${at(h * 60)}%` }}>
            {l}
          </span>
        ))}
      </p>
    </div>
  );
}

export function Calculator() {
  const [p, set] = useHoursPlan();
  const d = workOut(p);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const late = d.leave > BED;
  const never = d.atWork > 24 - p.start / 60;

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}${toQuery(p)}`);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard: the address bar has the same link.
    }
  }

  return (
    <div className="stage-panel grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-rows-[auto_1fr]">
      {/* On a phone the time comes first and the choices right under it, so both are in view while one changes. */}
      <div aria-live="polite" className="min-w-0 px-5 pt-7 pb-7 sm:px-10 sm:pt-9 sm:pb-8 lg:col-start-2">
        <p className="text-[17px] text-ink-2">{never ? "That’s more than a day holds. You’d work past" : "You’d go home at"}</p>
        <p className={clsx("mt-1 text-[64px] leading-none font-medium tracking-[-0.06em] sm:text-[96px]", late ? "text-danger" : "text-cta")}>{never ? "midnight" : clock(d.leave)}</p>
        <p className="mt-4 max-w-[46ch] text-[17px] leading-[1.55] text-ink">
          {tenths(d.bill)} billable hours take {tenths(d.atWork)} at work, on each of {whole(d.days)} working days. {late ? "Something has to give before the sleep does." : `You’d have ${stretch(BED - d.leave)} left before eleven.`}
        </p>
      </div>
      <form onSubmit={(e) => e.preventDefault()} className="flex min-w-0 flex-col gap-6 bg-[#f4f7fc] px-5 pt-7 pb-8 sm:px-9 sm:pt-9 lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <NumberBox kind="target" label="Your target for the year" value={p.target} onChange={(target) => set({ target })} after="hours" />
        <Slide
          kind="share"
          label="Billable share of your time at work"
          says={`${p.share}%`}
          value={p.share}
          onChange={(share) => set({ share })}
          hint="Lunch, email, meetings and admin are the rest. At 75%, ten hours at work is 7.5 on a timesheet."
        />
        <Slide kind="off" label="Weeks off" says={`${p.off} ${p.off === 1 ? "week" : "weeks"}`} value={p.off} onChange={(off) => set({ off })} hint="Vacation, holidays and sick days together." />
        <div className="grid grid-cols-2 gap-4">
          <label className="text-[15px] font-medium text-ink">
            Days a week
            <select value={p.days} onChange={(e) => set({ days: Number(e.target.value) })} className="site-select mt-1.5">
              {DAYS.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label className="text-[15px] font-medium text-ink">
            You start at
            <select value={p.start} onChange={(e) => set({ start: Number(e.target.value) })} className="site-select mt-1.5">
              {STARTS.map((m) => (
                <option key={m} value={m}>
                  {clock(m)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button type="button" onClick={() => void copy()} className={siteButton("secondary", "mt-auto gap-2 self-start")}>
          {copied ? <Check className="size-4.5" aria-hidden="true" /> : <Link2 className="size-4.5" aria-hidden="true" />}
          <span aria-live="polite">{copied ? "Copied" : "Copy a link to these numbers"}</span>
        </button>
      </form>
      <div className="min-w-0 px-5 pb-8 max-lg:pt-7 sm:px-10 sm:pb-10 lg:col-start-2">
        <TheDay start={p.start} bill={d.bill} atWork={d.atWork} />
        <dl className="mt-8 grid grid-cols-3 border-t border-line">
          {[
            ["Billable a day", tenths(d.bill)],
            ["A week", tenths(d.bill * p.days)],
            ["A month", whole(d.record / 12)],
          ].map(([t, v]) => (
            <div key={t} className="flex flex-col-reverse gap-0.5 pt-5">
              <dt className="text-[14.5px] text-ink-2">{t}</dt>
              <dd className="text-[28px] leading-tight font-medium tracking-[-0.03em] text-ink sm:text-[36px]">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
