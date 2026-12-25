"use client";

import { clsx } from "clsx";
import { CircleCheck, Clock3 } from "lucide-react";
import { useState } from "react";
import { siteButton } from "../buttons";
import { Face } from "../frame";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";

/* ---------- Counting from a trigger, on a calendar the visitor can press ---------- */

/** The grid opens on Sunday, January 3, 2027 and runs seven weeks. Days are counted from there. */
const FIRST = Date.UTC(2027, 0, 3);
const DAYS = Array.from({ length: 49 }, (_, i) => i);
const at = (i: number) => new Date(FIRST + i * 86_400_000);
const say = (i: number, o: Intl.DateTimeFormatOptions = { weekday: "long", month: "long", day: "numeric" }) => at(i).toLocaleDateString("en-US", { timeZone: "UTC", ...o });
const weekend = (i: number) => i % 7 === 0 || i % 7 === 6;

/** As the product counts: calendar days, and a last day on a weekend moves to the Monday (core/calendar/deadlines.ts). */
function due(trigger: number, days: number) {
  let d = trigger + days;
  while (weekend(d)) d++;
  return { day: d, landed: trigger + days };
}
const COUNTS = [
  { name: "Opposition due", short: "Opposition", days: 14 },
  { name: "Reply due", short: "Reply", days: 21 },
  { name: "Experts disclosed", short: "Experts", days: 30 },
];

export function CountIt() {
  const [trigger, setTrigger] = useState(4);
  const dates = COUNTS.map((c) => ({ ...c, ...due(trigger, c.days) }));
  const last = dates.at(-1)!.day;
  return (
    <section aria-labelledby="count-title" className={SECTION_Y}>
      <Shell className="grid gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] lg:gap-16">
        <div className="max-lg:order-2">
          <div aria-hidden="true" className="grid grid-cols-7 pb-2 text-[13px] text-muted">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <span key={d} className="px-2">
                {d}
              </span>
            ))}
          </div>
          <div role="group" aria-label="Pick the day the motion is served" className="paper grid grid-cols-7 overflow-hidden">
            {DAYS.map((i) => {
              const hit = dates.find((d) => d.day === i);
              const n = i - trigger;
              const counting = n > 0 && i <= last;
              const canServe = i < 14 && !weekend(i);
              const look = clsx(
                "relative flex h-[58px] flex-col justify-between border-line p-1.5 text-left transition-colors duration-300 sm:h-[86px] sm:p-2.5",
                i % 7 > 0 && "border-l",
                i > 6 && "border-t",
                i === trigger ? "bg-[#14284a] text-white" : hit ? "bg-cta text-white" : counting ? "bg-[#e8efff] text-ink" : weekend(i) ? "bg-[#f7f9fc] text-ink-2" : "bg-white text-ink",
              );
              const inner = (
                <>
                  <span className="sr-only">{`Served on ${say(i, { weekday: "long" })}, `}</span>
                  <span className="flex items-baseline justify-between gap-1">
                    <span className="text-[14px] font-medium tabular-nums sm:text-[16px]">{i === 0 || at(i).getUTCDate() === 1 ? say(i, { month: "short", day: "numeric" }) : at(i).getUTCDate()}</span>
                    {counting ? <span className={clsx("text-[11.5px] tabular-nums max-sm:hidden", hit ? "text-white" : "text-cta-ink")}>+{n}</span> : null}
                  </span>
                  <span className="truncate text-[13px] leading-4 font-medium max-sm:hidden">{i === trigger ? "Served" : hit?.short}</span>
                </>
              );
              return canServe ? (
                <button
                  key={i}
                  type="button"
                  aria-pressed={i === trigger}
                  onClick={() => setTrigger(i)}
                  className={clsx(look, "cursor-pointer focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cta", i !== trigger && !hit && "hover:bg-[#d8e4ff]")}
                >
                  {inner}
                </button>
              ) : (
                <div key={i} aria-hidden="true" className={look}>
                  {inner}
                </div>
              );
            })}
          </div>
          <SampleNote>Press another weekday in the first two weeks. The dates and the counts are samples: you enter the count your court&rsquo;s rule gives.</SampleNote>
        </div>
        <div>
          <h2 id="count-title" className={H2}>
            Move one date. <Soft>The rest follow.</Soft>
          </h2>
          <p className={clsx(LEDE, "mt-5")}>Each deadline remembers the day it counts from. When service slips by three days, you review the new dates once and they move together.</p>
          <dl aria-live="polite" className="mt-8 border-t border-line-strong">
            <div className="flex items-baseline justify-between gap-4 border-b border-line-strong py-4">
              <dt className="text-[15.5px] text-ink-2">Motion served</dt>
              <dd className="text-[17px] font-medium text-ink">{say(trigger, { weekday: "short", month: "short", day: "numeric" })}</dd>
            </div>
            {dates.map((d) => (
              <div key={d.name} className="flex min-h-[84px] items-start justify-between gap-4 border-b border-line-strong py-4">
                <dt className="text-[15.5px] text-ink-2">
                  <span className="block text-ink">{d.name}</span>
                  {d.days} days after
                </dt>
                <dd className="text-right text-[17px] font-medium text-cta-ink">
                  {say(d.day, { weekday: "short", month: "short", day: "numeric" })}
                  {d.day !== d.landed ? <span className="block text-[14px] font-normal text-warn">Day {d.days} is a {say(d.landed, { weekday: "long" })}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </Shell>
    </section>
  );
}

/* ---------- The second pair of eyes ---------- */

export function SecondLawyer() {
  const [tried, setTried] = useState<"none" | "priya" | "dana">("none");
  const done = tried === "dana";
  return (
    <section aria-labelledby="second-title" className={SECTION_Y}>
      <Shell>
        <div className={clsx("rounded-[14px] px-6 py-10 text-white transition-colors duration-500 sm:px-14 sm:py-16", done ? "bg-[#0a4fdc]" : "bg-[#14284a]")}>
          <h2 id="second-title" className="max-w-[17ch] text-[36px] leading-[1.05] font-medium tracking-[-0.042em] text-balance md:text-[52px]">
            Whoever counted it can&rsquo;t confirm it.
          </h2>
          <div className="mt-10 grid gap-10 md:mt-14 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-20">
            <div>
              <p className="flex items-center gap-2.5 text-[16px]">
                {done ? <CircleCheck className="size-5" aria-hidden="true" /> : <Clock3 className="size-5" aria-hidden="true" />}
                {done ? "Confirmed by Dana Hale" : "Pending verification"}
              </p>
              <p className="mt-3 text-[30px] leading-[1.15] font-medium tracking-[-0.035em] sm:text-[40px]">Opposition due Thursday, January 21</p>
              <p className="mt-4 max-w-[44ch] text-[16px] leading-7 text-white/90">14 days after the motion was served on January 7. Counted by Priya Shah in calendar days. Court holidays aren&rsquo;t counted in, so check them.</p>
            </div>
            <div className="lg:pt-8">
              <div className="flex flex-wrap gap-3">
                <button type="button" onClick={() => setTried("priya")} className="inline-flex h-12 items-center gap-2.5 rounded-md border border-white/45 px-4 text-[15px] font-medium hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                  <Face initials="PS" tint="blue" className="size-7! text-[10px]!" /> Confirm as Priya
                </button>
                <button type="button" onClick={() => setTried("dana")} className={siteButton("onBlue", "h-12! px-4!")}>
                  <Face initials="DH" tint="navy" className="size-7! text-[10px]!" /> Confirm as Dana
                </button>
              </div>
              <p aria-live="polite" className="mt-5 min-h-14 max-w-[42ch] text-[16px] leading-7">
                {tried === "priya" ? "Priya counted this date, so it has to be another attorney." : done ? "If the service date changes, this confirmation is undone and Dana sees both dates." : "Try both."}
              </p>
            </div>
          </div>
        </div>
      </Shell>
    </section>
  );
}

/* ---------- One week, seen by two people ---------- */

const HOURS = [9, 10, 11, 12, 1, 2, 3, 4];
const WEEK = ["Mon 11", "Tue 12", "Wed 13", "Thu 14", "Fri 15"];
type Ev = { day: number; from: number; to: number; title: string; more: string; walled?: boolean; look: string };
const EVENTS: Ev[] = [
  { day: 0, from: 1, to: 2, title: "Firm check-in", more: "Everyone", look: "bg-[#dfe8ff] text-[#17348f]" },
  { day: 1, from: 0.5, to: 2.5, title: "Ellis hearing", more: "Courtroom 6", walled: true, look: "bg-[#0f7c86] text-white" },
  { day: 1, from: 4, to: 5, title: "Okafor site call", more: "With Ada Okafor", look: "bg-cta text-white" },
  { day: 2, from: 2, to: 5, title: "Vance deposition", more: "Okafor site claim", look: "bg-[#14284a] text-white" },
  { day: 3, from: 1, to: 2, title: "Jordan Ellis", more: "Before mediation", walled: true, look: "bg-cta text-white" },
  { day: 3, from: 5, to: 6.5, title: "Consultation", more: "Maya Chen", look: "bg-[#7445d6] text-white" },
  { day: 4, from: 3, to: 5, title: "Ellis mediation prep", more: "Dana and Priya", walled: true, look: "bg-cta text-white" },
];

export function BusyWeek() {
  const [viewer, setViewer] = useState<"Priya" | "Theo">("Priya");
  return (
    <section aria-labelledby="busy-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <h2 id="busy-title" className={clsx(H2, "max-w-[17ch]")}>
            See when Dana&rsquo;s free. <Soft>Not always why.</Soft>
          </h2>
          <div role="group" aria-label="Whose view" className="flex shrink-0 gap-2">
            {(["Priya", "Theo"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={viewer === v}
                onClick={() => setViewer(v)}
                className={clsx("flex h-12 items-center gap-2.5 rounded-md px-4 text-[15px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta", viewer === v ? "bg-[#14284a] text-white" : "site-lift bg-paper text-ink hover:bg-[#f8faff]")}
              >
                <Face initials={v === "Priya" ? "PS" : "TB"} tint={v === "Priya" ? "blue" : "grey"} className="size-7! text-[10px]!" /> As {v}
              </button>
            ))}
          </div>
        </div>
        <div className="paper mt-9 overflow-x-auto" tabIndex={0} role="region" aria-label={`Dana's week, as ${viewer} sees it`}>
          <div className="grid min-w-[760px] grid-cols-[56px_repeat(5,minmax(0,1fr))]">
            <span className="border-b border-line" />
            {WEEK.map((d) => (
              <span key={d} className="border-b border-l border-line px-3 py-3 text-[14px] font-medium text-ink">
                {d}
              </span>
            ))}
            <div>
              {HOURS.map((h) => (
                <span key={h} className="block h-[52px] pt-1 pr-2 text-right text-[12.5px] text-muted">
                  {h} {h > 8 && h < 12 ? "AM" : "PM"}
                </span>
              ))}
            </div>
            {WEEK.map((d, i) => (
              <ul key={d} className="relative border-l border-line bg-[repeating-linear-gradient(to_bottom,transparent_0,transparent_51px,#edf1f6_51px,#edf1f6_52px)]">
                {EVENTS.filter((e) => e.day === i).map((e) => {
                  const hide = viewer === "Theo" && e.walled;
                  return (
                    <li
                      key={e.title}
                      style={{ top: e.from * 52 + 2, height: (e.to - e.from) * 52 - 5 }}
                      className={clsx("absolute inset-x-1 overflow-hidden rounded-[4px] px-2.5 py-1.5 text-[13.5px] leading-[1.35] transition-colors duration-300", hide ? "bg-[repeating-linear-gradient(135deg,#e6ebf3_0,#e6ebf3_6px,#f1f4f9_6px,#f1f4f9_12px)] text-ink-2" : e.look)}
                    >
                      <b className="block font-medium">{hide ? "Busy" : e.title}</b>
                      {hide ? null : <span className="block text-[12.5px]">{e.more}</span>}
                    </li>
                  );
                })}
              </ul>
            ))}
          </div>
        </div>
        <p aria-live="polite" className={clsx(LEDE, "mt-6 max-w-[64ch]")}>
          {viewer === "Theo"
            ? "Theo is walled off from the Ellis matter. All that shows is that Dana is busy: no title, client or place."
            : "Priya is on the Ellis matter, so every event on it is open. Now look as Theo."}
        </p>
      </Shell>
    </section>
  );
}
