"use client";

import { Fragment, useState, type CSSProperties } from "react";

/*
 * One old-fashioned clause and a slider that takes its padding out, a few words at a time, until the only words left
 * are the ones that did anything. Nothing is rewritten: what stands at the end was there all along.
 */
type Part = [words: string, cut: number];
const STEPS = 8;
/** The words, and the step at which they go. The ones at 9 stay. */
const CLAUSE: Part[] = [
  ["The", 9],
  ["undersigned Receiving Party", 7],
  ["(hereinafter, the", 5],
  ["Recipient", 9],
  [")", 5],
  ["hereby", 1],
  ["covenants, warrants and", 3],
  ["agrees that it", 7],
  ["will", 9],
  [", at all times", 6],
  ["from and after the date first written above,", 2],
  ["keep", 9],
  ["and maintain", 6],
  [", or cause to be kept and maintained,", 3],
  ["any and all of", 4],
  ["the", 9],
  ["aforementioned", 1],
  ["Confidential", 8],
  ["Information", 9],
  ["in the strictest confidence and", 6],
  ["absolutely", 4],
  ["secret", 9],
  [", and shall not, directly or indirectly,", 5],
  ["disclose,", 5],
  ["divulge, reveal, publish or otherwise make known", 2],
  ["the same", 5],
  [", or any part or portion thereof,", 3],
  ["to any person", 5],
  [", firm, corporation or other entity whatsoever", 2],
  [".", 9],
];

const count = (step: number) => CLAUSE.filter(([, cut]) => cut > step).flatMap(([w]) => w.match(/[A-Za-z]+/g) ?? []).length;

export function Cut() {
  const [step, setStep] = useState(0);
  return (
    <div className="cut" style={{ "--cut": step / STEPS } as CSSProperties}>
      <p className="cut-words">
        {CLAUSE.map(([words, cut], i) => (
          <Fragment key={i}>
            <span data-gone={cut <= step || undefined}>
              {i > 0 && !/^[,.)]/.test(words) ? " " : ""}
              {words}
            </span>
          </Fragment>
        ))}
      </p>
      <div className="cut-bar">
        <label htmlFor="cut">Cut the legalese</label>
        <input id="cut" type="range" min={0} max={STEPS} value={step} onChange={(e) => setStep(Number(e.target.value))} className="scrub" aria-valuetext={`${count(step)} words left`} />
        <output htmlFor="cut">{count(step)} words</output>
      </div>
    </div>
  );
}
