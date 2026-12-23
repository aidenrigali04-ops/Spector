"use client";

import { clsx } from "clsx";
import { useState } from "react";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";

/* ---------- Every matter at the firm, as each person sees it ---------- */

const COLS = 40;
const ROWS = 12;
const ALL = COLS * ROWS;
/** A steady scatter, so the picture is the same on every visit: which matters each wall hides. */
const scattered = (seed: number, count: number) => {
  const hit = new Set<number>();
  for (let n = seed; hit.size < count; n = (n * 137 + 71) % 7919) hit.add(n % ALL);
  return hit;
};
const VIEWERS = [
  { id: "owner", name: "Managing partner", hidden: new Set<number>(), body: "Walled from nothing. Every matter answers." },
  { id: "lateral", name: "Lateral hire", hidden: scattered(17, 38), body: "Came from a firm across the table from yours. The matters against that firm’s clients are gone." },
  { id: "deal", name: "Litigation associate", hidden: scattered(401, 14), body: "Kept away from a confidential deal and everything filed under it." },
];

export function EveryMatter() {
  const [at, setAt] = useState(1);
  const v = VIEWERS[at]!;
  return (
    <section aria-labelledby="every-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <h2 id="every-title" className={clsx(H2, "max-w-[16ch]")}>
            {ALL} matters. <Soft>Not all of them for everyone.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[42ch] lg:pb-1")}>Each square is a matter at a sample firm. Change who&rsquo;s looking. The gaps are only drawn for you: the person searching isn&rsquo;t told that anything is missing.</p>
        </div>
        <div role="group" aria-label="Who is looking" className="mt-9 flex flex-wrap gap-2">
          {VIEWERS.map((x, i) => (
            <button
              key={x.id}
              type="button"
              aria-pressed={i === at}
              onClick={() => setAt(i)}
              className={clsx("h-11 rounded-md px-4 text-[15px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta", i === at ? "bg-[#14284a] text-white" : "site-lift bg-paper text-ink hover:bg-[#f8faff]")}
            >
              {x.name}
            </button>
          ))}
        </div>
        <div aria-hidden="true" className="mt-7 grid gap-[3px] [grid-template-columns:repeat(24,minmax(0,1fr))] sm:gap-1.5 sm:[grid-template-columns:repeat(40,minmax(0,1fr))]">
          {Array.from({ length: ALL }, (_, i) => {
            const gone = v.hidden.has(i);
            return <span key={i} className={clsx("aspect-square rounded-[2px] transition-[background-color,transform] duration-500 motion-reduce:transition-none sm:rounded-[3px]", gone ? "scale-50 bg-[#d3deef]" : "bg-cta")} style={{ transitionDelay: gone ? `${(i % 23) * 12}ms` : "0ms" }} />;
          })}
        </div>
        <div aria-live="polite" className="mt-7 flex flex-col gap-x-14 gap-y-3 md:flex-row md:items-baseline">
          <p className="shrink-0 text-[44px] leading-none font-medium tracking-[-0.055em] text-ink tabular-nums md:text-[64px]">
            {ALL - v.hidden.size}
            <span className="ml-3 text-[19px] tracking-[-0.02em] text-ink-2">matters to find</span>
          </p>
          <p className="max-w-[46ch] text-[17px] leading-7 text-ink-2">{v.body}</p>
        </div>
        <SampleNote>A sample firm, not a customer.</SampleNote>
      </Shell>
    </section>
  );
}
