"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { useId, useState } from "react";
import { siteButton } from "../buttons";
import type { Line, Run } from "../templates/format";
import { Lines } from "../templates/paper";
import { NIGHTS, LINES, nightName, USUAL, type Usual } from "./nights";
import { PARENTS, Schedule, useYear } from "./nights-hero";

/* Where the count matters ------------------------------------------------------------------------------------------- */

/** Past half the year it's the other parent's nights that are counted, so the scale stops there. */
const HALF = 183;
const nightsOf = (n: number) => `${n} night${n === 1 ? "" : "s"}`;

export function StateLines() {
  const { his } = useYear();
  // The parent with fewer nights is the one each state's line is about.
  const fewer = Math.min(his, NIGHTS - his);
  const name = his <= NIGHTS - his ? PARENTS[1] : PARENTS[0];
  const pct = (n: number) => `${(n / HALF) * 100}%`;
  return (
    <div className="lin">
      <div className="lin-pick">
        <Schedule />
      </div>
      <div aria-hidden="true" className="lin-scale">
        {LINES.map((l) => (
          <span key={l.state} className={clsx("lin-at", fewer >= l.nights && "is-past")} style={{ left: pct(l.nights) }}>
            <b>{l.nights}</b>
            <i>{l.state}</i>
          </span>
        ))}
        <span className="lin-nights">
          <span style={{ width: pct(fewer) }} />
        </span>
        <span className="lin-now" style={{ left: pct(fewer) }}>
          {name}, {fewer}
        </span>
      </div>
      <p className="sr-only">
        {name} has {nightsOf(fewer)}.
      </p>
      <ul className="lin-states">
        {LINES.map((l) => {
          const past = fewer - l.nights;
          return (
            <li key={l.state}>
              <h3>
                {l.state}, {l.nights}
              </h3>
              <p className={clsx("lin-by", past >= 0 && "is-past")}>{past > 0 ? `${nightsOf(past)} past it` : past === 0 ? "Right on it" : `${nightsOf(-past)} short`}</p>
              <p>{l.what}</p>
              <a href={l.href} target="_blank" rel="noreferrer">
                {l.source}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* He said, she said ------------------------------------------------------------------------------------------------- */

/** Twelve Wednesdays at the school gate, 2027. Fictional. */
const PICKUPS: { on: string; at: string; by: 0 | 1 }[] = [
  { on: "March 3", at: "3:04 PM", by: 1 },
  { on: "March 10", at: "3:11 PM", by: 1 },
  { on: "March 17", at: "3:02 PM", by: 1 },
  { on: "March 24", at: "3:09 PM", by: 1 },
  { on: "March 31", at: "3:15 PM", by: 1 },
  { on: "April 7", at: "3:26 PM", by: 0 },
  { on: "April 14", at: "3:31 PM", by: 0 },
  { on: "April 21", at: "3:06 PM", by: 1 },
  { on: "April 28", at: "3:29 PM", by: 0 },
  { on: "May 5", at: "3:03 PM", by: 1 },
  { on: "May 12", at: "3:08 PM", by: 1 },
  { on: "May 19", at: "3:24 PM", by: 0 },
];
const CAME = PICKUPS.filter((p) => p.by === 1).length;

type Voice = "he" | "she" | "page";
const VOICES: { id: Voice; who: string; says: string; /** The rows it points at. */ rows: (p: (typeof PICKUPS)[number]) => boolean; found: string }[] = [
  { id: "he", who: `${PARENTS[1]} said`, says: "“I’ve picked them up every Wednesday since March.”", rows: (p) => p.by === 0, found: `${PARENTS[0]} signed for four of them.` },
  { id: "she", who: `${PARENTS[0]} said`, says: "“He hasn’t come once since March.”", rows: (p) => p.by === 1 && !p.on.startsWith("March"), found: "He signed three times in April and May." },
  { id: "page", who: "The page says", says: `${PARENTS[1]} signed for them on ${CAME} of ${PICKUPS.length} Wednesdays.`, rows: (p) => p.by === 1, found: "School pick-up record, page 1" },
];

export function Said() {
  const id = useId();
  const [voice, hear] = useState<Voice>("page");
  const heard = VOICES.find((v) => v.id === voice)!;
  return (
    <div className="said">
      <fieldset>
        <legend className="sr-only">Who says what about Wednesdays</legend>
        {VOICES.map((v) => (
          <label key={v.id} className={clsx("said-one", v.id === "page" && "is-page")}>
            <input type="radio" name={id} checked={v.id === voice} onChange={() => hear(v.id)} />
            <span className="said-who">{v.who}</span>
            <span className="said-words">{v.says}</span>
            <span className="said-found">{v.found}</span>
          </label>
        ))}
      </fieldset>
      <div className="said-page">
        <p>Westbrook Elementary School</p>
        <p>Pick-up record, Wednesdays, March to May 2027</p>
        <table>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Time</th>
              <th scope="col">Signed out by</th>
            </tr>
          </thead>
          <tbody>
            {PICKUPS.map((p) => (
              <tr key={p.on} className={clsx(heard.rows(p) && "is-lit")}>
                <td>{p.on}</td>
                <td>{p.at}</td>
                <td>{PARENTS[p.by]} Hassan</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* The plan ---------------------------------------------------------------------------------------------------------- */

const PLAN = "parenting-plan";

/** The plan's part about where the children live, as the template writes it for the schedule chosen. */
export function PlanPart({ parts }: { parts: Record<Usual, Line[]> }) {
  const { usual, summer } = useYear();
  const fill = (runs: Run[]) => runs.map((r) => (r.from === "summer" ? { ...r, text: String(summer) } : r));
  const lines = parts[usual].filter((l) => summer || !l.runs.some((r) => r.from === "summer")).map((l) => ({ ...l, runs: fill(l.runs) }));
  const carry = () => {
    const key = `spector:template:${PLAN}`;
    try {
      const kept: unknown = JSON.parse(sessionStorage.getItem(key) ?? "{}");
      sessionStorage.setItem(key, JSON.stringify({ ...(kept && typeof kept === "object" ? kept : {}), ...USUAL[usual].plan, ...(summer ? { summer: String(summer) } : {}) }));
    } catch {
      // Storage refused: the template opens with its own schedule.
    }
  };
  return (
    <>
      <div className="plan-do">
        <Schedule />
        <Link href={`/legal-templates/${PLAN}`} onClick={carry} className={siteButton("primary", "mt-4")}>
          Fill in the whole plan
        </Link>
      </div>
      <div role="group" aria-label="From the parenting plan" className="plan-paper tpl-is-contract">
        <div className="tpl-words">
          <Lines lines={lines} />
        </div>
      </div>
    </>
  );
}

/* The version for the fridge ---------------------------------------------------------------------------------------- */

/** Monday, September 13, 2027: two ordinary weeks, once school is back. */
const MONDAY = 255;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function Fridge() {
  const { nights } = useYear();
  return (
    <div className="fridge">
      <p>Where we sleep</p>
      <div>
        {DAYS.map((d) => (
          <b key={d}>{d}</b>
        ))}
        {Array.from({ length: 14 }, (_, i) => {
          const his = nights[MONDAY + i]!;
          return (
            <span key={i} className={clsx(his && "is-his")}>
              <small>{nightName(MONDAY + i).split(" ").at(-1)}</small>
              {his ? "Dad" : "Mom"}
            </span>
          );
        })}
      </div>
    </div>
  );
}
