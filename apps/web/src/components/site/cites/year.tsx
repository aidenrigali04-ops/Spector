"use client";

import { clsx } from "clsx";
import { useState, type CSSProperties } from "react";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { FIRST_YEAR, LAST_YEAR, shelvesOf, type YearSet } from "./year-shelf";
import { bindingOf } from "./wall-run";

const DECADES = Array.from({ length: Math.floor(LAST_YEAR / 10) - Math.ceil(FIRST_YEAR / 10) + 1 }, (_, i) => (Math.ceil(FIRST_YEAR / 10) + i) * 10);

/** One year of case law to scale: every volume that came out is one spine, federal reports over state ones. */
export function YearShelf() {
  const [year, setYear] = useState(1987);
  const { federal, state, volumes } = shelvesOf(year);
  return (
    <section aria-labelledby="year-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="year-title" className={clsx(H2, "max-w-[15ch]")}>
            Which volumes came out <Soft>in {year}?</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:w-[430px] lg:shrink-0 lg:pb-1")}>
            The quickest test of a citation. A 1987 case can&rsquo;t be in F.3d, because the first volume came out in 1993.
          </p>
        </div>
        <div className="year-rule" style={{ "--at": (year - FIRST_YEAR) / (LAST_YEAR - FIRST_YEAR) } as CSSProperties}>
          <label htmlFor="year" className="sr-only">
            Year
          </label>
          <input id="year" type="range" min={FIRST_YEAR} max={LAST_YEAR} value={year} onChange={(e) => setYear(Number(e.target.value))} />
          <p aria-hidden="true">
            {DECADES.map((decade) => (
              <span key={decade} style={{ "--at": (decade - FIRST_YEAR) / (LAST_YEAR - FIRST_YEAR) } as CSSProperties}>
                {decade}
              </span>
            ))}
          </p>
        </div>
        <div className="year-case">
          <Row label="Federal courts" sets={federal} />
          <Row label="State courts" sets={state} />
        </div>
        <p className="mt-6 max-w-[88ch] text-[15px] leading-6 text-ink-2">
          About {volumes} volumes, one spine for each. The first and last of a set can also hold cases from the year next to it.
          {year > 2014 ? " New York’s N.Y.S.3d isn’t drawn, because we have no count of it." : ""}
        </p>
      </Shell>
    </section>
  );
}

function Row({ label, sets }: { label: string; sets: YearSet[] }) {
  return (
    <div>
      <h3>{label}</h3>
      <ul className="year-row">
        {sets.map(({ abbr, from, to }) => (
          <li key={abbr}>
            <i aria-hidden="true" className="year-books" data-binding={bindingOf(abbr)} style={{ "--n": to - from + 1 } as CSSProperties} />
            <span>
              <b>{abbr}</b> <span className="sr-only">volumes </span>
              {from}
              {to > from ? `–${to}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
