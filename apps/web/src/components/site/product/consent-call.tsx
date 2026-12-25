"use client";

import { clsx } from "clsx";
import { useState, type CSSProperties } from "react";
import { LEDE, SampleNote } from "../heading";

/*
 * Who had agreed, at every minute of one call. Each person is a strand: thin and apart until they say yes, then thick
 * and part of the band. The band is whole only while everyone on the call is in it.
 */

/** The call's length, in minutes from 2:00 PM. */
const LENGTH = 40;
/** How far the strands run past either end of it, out of the picture. */
const SPARE = 1.6;
const WIDE = LENGTH + SPARE * 2;
/** The drawing's height; its width is the call. */
const TALL = 300;
const THICK = 31;
const THIN = 4;

interface Person {
  name: string;
  joined: number;
  yes: number;
  left?: number;
  /** Where the strand runs while it's apart, and its place in the band. */
  apart: number;
  within: number;
  color: string;
}
const PEOPLE: Person[] = [
  { name: "Marcus", joined: 0, yes: 3, left: 29, apart: 20, within: 100, color: "#ffffff" },
  { name: "Dana", joined: 0, yes: 1, apart: 60, within: 133, color: "#d5e3ff" },
  { name: "Jordan", joined: 0, yes: 2, apart: 240, within: 166, color: "#b3ccff" },
  { name: "Rosa", joined: 11, yes: 15, apart: 280, within: 199, color: "#e9f0ff" },
];

const r1 = (n: number) => Math.round(n * 10) / 10;
/** A strand's outline: along its upper edge and back along its lower one, easing where it joins or leaves the band. */
function strand(p: Person): string {
  const from = p.joined || -SPARE;
  const stops: [t: number, y: number, w: number][] = [[from, p.apart, THIN]];
  const turn = (at: number, from: [number, number], to: [number, number]) => stops.push([at - 1.3, ...from], [at + 1.3, ...to]);
  turn(p.yes, [p.apart, THIN], [p.within, THICK]);
  if (p.left) turn(p.left, [p.within, THICK], [p.apart, THIN]);
  stops.push([LENGTH + SPARE, stops.at(-1)![1], stops.at(-1)![2]]);
  const edge = (points: [number, number][]) =>
    points
      .map(([t, y], i) => {
        const x = r1((t + SPARE) * 10);
        const last = points[i - 1];
        if (!last) return `${x} ${r1(y)}`;
        if (last[1] === y) return `L${x} ${r1(y)}`;
        const mid = r1(((last[0] + SPARE) * 10 + x) / 2);
        return `C${mid} ${r1(last[1])} ${mid} ${r1(y)} ${x} ${r1(y)}`;
      })
      .join("");
  return `M${edge(stops.map(([t, y, w]) => [t, y - w / 2]))}L${edge(stops.map(([t, y, w]): [number, number] => [t, y + w / 2]).reverse())}Z`;
}
const STRANDS = PEOPLE.map((p) => ({ ...p, d: strand(p) }));

const clock = (t: number) => `2:${String(t).padStart(2, "0")}`;
const names = (list: string[]) => (list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);

function at(t: number) {
  const here = PEOPLE.filter((p) => p.joined <= t);
  const agreed = here.filter((p) => p.yes <= t && !(p.left && p.left <= t));
  const gone = here.find((p) => p.left && p.left <= t);
  const late = here.find((p) => p.joined > 0 && p.yes > t);
  const waiting = here.filter((p) => p.yes > t);
  const says = gone
    ? `${gone.name} took it back at ${clock(gone.left!)}.`
    : late
      ? `${late.name} joined at ${clock(late.joined)} and hasn’t agreed yet.`
      : waiting.length === here.length
        ? "The call has just begun. Nobody has agreed yet."
        : waiting.length
          ? `${names(waiting.map((p) => p.name))} ${waiting.length > 1 ? "haven’t" : "hasn’t"} agreed yet.`
          : "Everyone on the call has agreed.";
  const record = PEOPLE.flatMap((p) => [
    { t: p.yes, what: `${p.name} agreed` },
    ...(p.left ? [{ t: p.left, what: `${p.name} withdrew` }] : []),
  ])
    .filter((e) => e.t <= t)
    .sort((a, b) => b.t - a.t)[0];
  return { says, count: `${agreed.length} of ${here.length} agreed`, record: record ? `${record.what} at ${clock(record.t)} PM. Written down by Dana.` : "No entries yet." };
}

/** The stretches when everyone on the call had agreed. */
const WHOLE: [from: number, to: number][] = [
  [3, 11],
  [15, 29],
];
const wide = (minutes: number) => `${r1((minutes / WIDE) * 1000) / 10}%`;
const x = (t: number) => wide(t + SPARE);

function Strands() {
  return (
    <svg viewBox={`0 0 ${WIDE * 10} ${TALL}`} preserveAspectRatio="none">
      {STRANDS.map((s) => (
        <path key={s.name} d={s.d} fill={s.color} />
      ))}
    </svg>
  );
}

export function ConsentCall({ titleId }: { titleId: string }) {
  const [t, setT] = useState(12);
  const now = at(t);
  return (
    <>
      <div className="yes-panel">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id={titleId} className="text-[36px] leading-[1.05] font-medium tracking-[-0.042em] text-balance md:text-[52px]">
            Everyone said yes. <span className="text-[#a9c5ff]">When?</span>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] text-white! lg:pb-1")}>
            If you record a call, keep who agreed beside your notes. Each answer has its time and the name of whoever wrote it down. A new answer goes under the old one, and nobody can edit either.
          </p>
        </div>
        <div className="yes-call" style={{ "--t": x(t) } as CSSProperties}>
          <div aria-hidden="true" className="yes-strands is-ahead">
            <Strands />
          </div>
          <div aria-hidden="true" className="yes-strands">
            <Strands />
          </div>
          <div aria-hidden="true" className="yes-names">
            {PEOPLE.map((p) => (
              <b key={p.name} className={clsx("yes-name", t >= p.yes + 1.4 && "is-past")} style={{ left: x(p.yes + (p.joined ? 1.7 : 4.6 - p.yes)), top: `${(p.within / TALL) * 100}%` }}>
                {p.name}
              </b>
            ))}
            <span className="yes-event" style={{ left: x(11), top: `${(280 / TALL) * 100}%` }}>
              Rosa joins
            </span>
            <span className="yes-event is-over" style={{ "--at": x(30.6), top: `${(20 / TALL) * 100}%` } as CSSProperties}>
              Marcus withdraws
            </span>
          </div>
          <input type="range" min={0} max={LENGTH} step={1} value={t} onChange={(e) => setT(Number(e.target.value))} aria-label="A minute of the call" aria-valuetext={`${clock(t)} PM. ${now.says}`} />
          <span aria-hidden="true" className="yes-hand">
            <b>{clock(t)}</b>
          </span>
          <div aria-hidden="true" className="yes-whole">
            <s style={{ left: x(0) }}>2:00</s>
            <s style={{ left: x(LENGTH) }}>2:40</s>
            {WHOLE.map(([from, to]) => (
              <span key={from} style={{ left: x(from), width: wide(to - from) }}>
                <i>Everyone, </i>
                {to - from} min
              </span>
            ))}
          </div>
        </div>
        <div className="yes-now">
          <p className="yes-says">{now.says}</p>
          <p>
            <b>{now.count}</b>
            <span>{now.record}</span>
          </p>
        </div>
      </div>
      <SampleNote>Spector doesn&rsquo;t record calls yet, so this is for whatever does. The people on this one are made up.</SampleNote>
    </>
  );
}
