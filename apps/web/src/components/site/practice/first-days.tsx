"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { createContext, useContext, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { addDays, dayNumber, daysBetween, localToday, longDate, weekday } from "@/components/try/dates";
import { siteButton } from "../buttons";
import { SITE_LINKS, START_TRIAL } from "../links";
import { ribbon, TALL, WIDE, type Sheet } from "./ribbon";
import { closed, firstNinety, say, type Due } from "./served";

/*
 * One date runs the litigation page: the day the client was served. The hero's ribbon, the count under it and the
 * papers further down all follow it.
 */

/** Its 21st day is a holiday and its last count ends on a holiday weekend, so both of the rules' moves show. */
const SAMPLE = "2027-06-14";

interface Served {
  /** What's in the field, which can be half a date. */
  typed: string;
  type: (value: string) => void;
  dues: Due[];
  /** How often it's changed, and the day it was before. */
  turns: number;
  before: string;
}
const Days = createContext<Served | null>(null);

export function ServedOn({ children }: { children: ReactNode }) {
  const [typed, setTyped] = useState(SAMPLE);
  const [at, move] = useState({ day: SAMPLE, before: SAMPLE, turns: 0 });
  const value = useMemo<Served>(
    () => ({
      typed,
      type: (next) => {
        setTyped(next);
        // A year still being typed arrives as 0002, 0020 and 0202 first.
        if (/^(19[5-9]|20)\d/.test(next)) move((was) => (was.day === next ? was : { day: next, before: was.day, turns: was.turns + 1 }));
      },
      dues: firstNinety(at.day),
      turns: at.turns,
      before: at.before,
    }),
    [typed, at],
  );
  return <Days value={value}>{children}</Days>;
}

export function useServed(): Served {
  const got = useContext(Days);
  if (!got) throw new Error("useServed outside ServedOn");
  return got;
}

const month = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
export const monthOf = (day: string) => month.format(new Date(`${day}T00:00:00Z`));

/* The ribbon ------------------------------------------------------------------------------------------------------- */

const PAGES = 98;
const NEAR = ribbon(PAGES, WIDE);
const PHONE = ribbon(PAGES, TALL);

const place = (s: Sheet) => `translate(${s.x}cqw,${s.y}cqw) translate(-50%,-50%) matrix(${s.m.join(",")},0,0)`;
/** Paper in this light: white in the sun, sky blue in the shade, and a deeper blue behind. */
const paper = ({ light, back }: Sheet) => {
  const [dark, bright] = back ? [[150, 178, 242], [214, 226, 254]] : [[176, 197, 246], [255, 255, 255]];
  return `rgb(${dark!.map((d, i) => Math.round(d + (bright![i]! - d) * Math.min(1, light * 1.12))).join(" ")})`;
};
const TILT = [-4, 2.5, -4, 3, 6];

function Ribbon({ onPick }: { onPick: () => void }) {
  const { dues, turns, before } = useServed();
  const first = dues[0]!.day;
  return (
    <div aria-hidden="true" className="rib" data-turned={turns > 0 || undefined}>
      {NEAR.map((s, i) => {
        const day = addDays(first, i);
        return (
          <span
            key={i}
            className={clsx("rib-day", s.back && "is-back", !s.back && closed(day) && "is-closed")}
            style={{ "--w": place(s), "--ws": s.size, "--t": place(PHONE[i]!), "--ts": PHONE[i]!.size, "--i": i, zIndex: PAGES - i } as CSSProperties}
          >
            <span key={turns} className="rib-face" style={{ background: paper(s) }}>
              {s.back ? null : (
                <>
                  <b>{dayNumber(day)}</b>
                  {turns ? <s>{dayNumber(addDays(before, i))}</s> : null}
                </>
              )}
            </span>
          </span>
        );
      })}
      {dues.map((d, n) => {
        const i = daysBetween(first, d.day);
        return (
          <span
            key={d.id}
            className={clsx("rib-key", n === 0 && "is-first", n === dues.length - 1 && "is-last")}
            onClick={n === 0 ? onPick : undefined}
            style={{ "--x": NEAR[i]!.x, "--y": NEAR[i]!.y, "--tx": PHONE[i]!.x, "--ty": PHONE[i]!.y, "--tilt": `${TILT[n]}deg`, "--i": i, zIndex: PAGES * 2 - i } as CSSProperties}
          >
            <i>{monthOf(d.day)}</i>
            <b>{dayNumber(d.day)}</b>
            <small>{d.name}</small>
          </span>
        );
      })}
    </div>
  );
}

/* The field and the two things to do ------------------------------------------------------------------------------- */

/** The four dates as a calendar file, each with how it was counted. */
async function toCalendar(dues: Due[]) {
  const { toIcs } = await import("@spector/core");
  const served = dues[0]!.day;
  const text = toIcs(
    dues.slice(1).map((d) => ({
      uid: `${served}-${d.id}@first-days.spector`,
      title: d.name,
      description: `${d.why} ${d.rule}, Federal Rules of Civil Procedure. Served ${longDate(served)}. A judge’s order or a local rule can change this: check it before you rely on it.`,
      location: null,
      allDay: true,
      startsAt: null,
      endsAt: null,
      startDate: d.day,
      endDate: addDays(d.day, 1),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      recurrence: null,
      exdates: [],
      recurrenceId: null,
      private: false,
    })),
    { name: "First 90 days", now: new Date().toISOString() },
  );
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `first-90-days-from-${served}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The hero's words come from the page; the date, the buttons and the ribbon are here. */
export function DaysHero({ children }: { children: ReactNode }) {
  const { typed, type, dues, turns } = useServed();
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  const [saved, setSaved] = useState(-1);
  const pick = () => {
    field.current?.focus();
    try {
      field.current?.showPicker();
    } catch {
      // Not every browser opens its calendar from here; the field is ready to type in.
    }
  };
  return (
    <>
      <div className="lit-words">
        {children}
        <div className="lit-served">
          <label htmlFor={id}>Client served on</label>
          <input ref={field} id={id} type="date" min="1950-01-01" max="2099-12-31" value={typed} onChange={(e) => type(e.target.value)} />
          <button type="button" onClick={() => type(localToday())}>
            Today
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Link href={SITE_LINKS.startFree} className={siteButton("white")}>
            {START_TRIAL}
          </Link>
          <button
            type="button"
            className={siteButton("glass")}
            onClick={() => {
              void toCalendar(dues);
              setSaved(turns);
            }}
          >
            Add to my calendar
          </button>
        </div>
        <p role="status" className="sr-only">
          {saved === turns ? "Downloaded a calendar file with four dates. " : ""}
          {turns ? dues.slice(1).map((d) => `${d.name}: ${say(d.day)}.`).join(" ") : ""}
        </p>
      </div>
      <Ribbon onPick={pick} />
    </>
  );
}

/* How each was counted --------------------------------------------------------------------------------------------- */

/** The order they follow from each other in, which isn't the order they come in. */
const CHAIN = ["answer", "order", "plan", "disclosures"] as const;

export function Counted() {
  const { dues } = useServed();
  const by = Object.fromEntries(dues.map((d) => [d.id, d])) as Record<Due["id"], Due>;
  const start = dues[0]!.day;
  // A week more than it needs, so the last month's name has room.
  const long = daysBetween(start, by.order.day) + 9;
  const at = (day: string, after = 0) => ((daysBetween(start, day) + after) / long) * 100;
  const days = Array.from({ length: long }, (_, i) => addDays(start, i));
  const months = days.filter((d, i) => i === 0 || dayNumber(d) === 1);
  const holidays = days.filter((d) => ![0, 6].includes(weekday(d)) && closed(d));
  const from: Record<(typeof CHAIN)[number], string> = { answer: start, order: "", plan: by.order.day, disclosures: by.plan.day };
  // The judge's order is counted from whichever clock runs out first.
  from.order = by.order.why.startsWith("60") ? by.answer.day : start;
  const half = 50 / long;
  // Every Saturday and Sunday, as one repeating stripe.
  const sat = ((6 - weekday(start) + 7) % 7) / long;
  const pct = (n: number) => `${Math.round(n * 1e5) / 1e3}%`;
  const weekends = `repeating-linear-gradient(90deg, rgb(73 112 214 / 0.085) ${pct(sat)} ${pct(sat + 2 / long)}, transparent ${pct(sat + 2 / long)} ${pct(sat + 7 / long)})`;
  return (
    <div className="cnt">
      <p aria-hidden="true" className="cnt-months">
        {months.map((d, i) =>
          // One that has only a few days of room at either end goes without its name.
          at(months[i + 1] ?? addDays(start, long)) - at(d) < 8 ? null : (
            <span key={d} style={{ left: `${at(d)}%` }}>
              {monthOf(d).slice(0, 3)}
              <span className="max-sm:hidden">{monthOf(d).slice(3)}</span>
            </span>
          ),
        )}
      </p>
      <ol>
        {CHAIN.map((id, n) => {
          const d = by[id];
          const then = CHAIN[n + 1];
          const back = id === "plan";
          const end = d.landed ?? d.day;
          const [a, b] = back ? [at(end), at(from[id])] : [at(from[id]), at(end)];
          return (
            <li key={id}>
              <div className="cnt-what">
                <h3>{d.name}</h3>
                <p className="cnt-date">{say(d.day)}</p>
                <p className="cnt-why">
                  {d.why}{" "}
                  <a href={d.href} target="_blank" rel="noreferrer">
                    {d.rule}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </p>
              </div>
              <div aria-hidden="true" className="cnt-line" style={{ background: weekends }}>
                {holidays.map((h) => (
                  <span key={h} className="cnt-shut" style={{ left: `${at(h)}%`, width: `${100 / long}%` }} />
                ))}
                {n === 0 ? (
                  <span className="cnt-due" style={{ left: `${half}%` }}>
                    {dayNumber(start)}
                  </span>
                ) : null}
                <span className={clsx("cnt-run", back && "is-back")} style={{ left: `${a + half}%`, width: `${b - a}%` }}>
                  <span className={clsx(Math.abs(daysBetween(from[id], end)) < 20 && "max-sm:hidden")}>
                    {Math.abs(daysBetween(from[id], end))} days{back ? <span className="max-sm:hidden"> back</span> : null}
                  </span>
                </span>
                {d.landed ? <span className="cnt-hop" style={{ left: `${Math.min(at(d.landed), at(d.day)) + half}%`, width: `${Math.abs(at(d.day) - at(d.landed))}%` }} /> : null}
                {then && from[then] === d.day ? <span className="cnt-then" style={{ left: `${at(d.day) + half}%` }} /> : null}
                <span className="cnt-due" style={{ left: `${at(d.day) + half}%` }}>
                  {dayNumber(d.day)}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
