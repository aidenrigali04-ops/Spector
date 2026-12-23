"use client";

import { clsx } from "clsx";
import { useId, useState, type CSSProperties } from "react";
import { ASKS, LEASES, lit, WINDOWS, type Ask } from "./leases";

/** A building's leases, asked one question at a time. The answer is in its windows, and beside each floor in words. */
export function Building() {
  const [ask, setAsk] = useState<Ask>("rise");
  const [open, setOpen] = useState(ASKS.rise.rows[0]!);
  const name = useId();
  const about = ASKS[ask];
  return (
    <div className="bld">
      <fieldset className="bld-asks">
        <legend className="sr-only">Ask all seven leases</legend>
        {(Object.keys(ASKS) as Ask[]).map((a) => (
          <label key={a}>
            <input
              type="radio"
              name={name}
              checked={a === ask}
              onChange={() => {
                setAsk(a);
                setOpen(ASKS[a].rows[0]!);
              }}
              className="sr-only"
            />
            {ASKS[a].ask}
          </label>
        ))}
      </fieldset>
      <p role="status" className="bld-found">
        {about.found}
      </p>
      <div className="bld-top">
        <div className="bld-roof" aria-hidden="true" />
        <p>{about.window}</p>
      </div>
      <ol>
        {LEASES.map((l, i) => {
          const c = l.cells[ask];
          const on = lit(c);
          return (
            <li key={l.tenant} className={clsx("bld-floor", i === open && "is-open", about.rows.includes(i) && "is-found", i === LEASES.length - 1 && "is-street")}>
              <button type="button" aria-expanded={i === open} onClick={() => setOpen(i)}>
                <span aria-hidden="true" className="bld-wall">
                  {Array.from({ length: WINDOWS }, (_, w) => (
                    <span key={w} className={clsx("bld-window", w < on && "is-lit")} style={{ "--w": w } as CSSProperties} />
                  ))}
                </span>
                <span className="bld-text">
                  <span className="bld-tenant">{l.tenant}</span>
                  <span className="bld-says">{c.says}</span>
                  <span className="bld-page">Page {c.page}</span>
                  {i === open ? <q>{c.words}</q> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
