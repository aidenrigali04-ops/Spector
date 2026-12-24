"use client";

import { clsx } from "clsx";
import { useState, type CSSProperties } from "react";
import { siteButton } from "../buttons";

/*
 * What a closing is waiting for, as the cuts in the house key. A paper that came in is cut; one that hasn't is only marked
 * where it goes. The details under the key are the ones a matter's waiting list keeps.
 */

interface Paper {
  what: string;
  /** Said under it while it's out, and once it's in. */
  from: string;
  came: string;
  /** The day it came in, or nothing while the firm waits. */
  on?: string;
  proof: string;
  owner: string;
  backup: string;
  review: string;
  /** How deep its cut goes. */
  deep: number;
}
const PAPERS: Paper[] = [
  { what: "Lot survey", from: "Alder Land Surveyors", came: "The stamped survey of 3 Orchard Lane.", on: "January 5", proof: "A survey with the surveyor’s stamp", owner: "Sam Reyes", backup: "Priya Natarajan", review: "January 8", deep: 38 },
  { what: "Title search", from: "Casco Bay Title", came: "Forty years of deeds, and no liens.", on: "January 8", proof: "The search and the promise to insure", owner: "Priya Natarajan", backup: "Sam Reyes", review: "January 12", deep: 24 },
  { what: "Court papers", from: "the probate court", came: "A certified copy that lets Helen sell for the estate.", on: "January 11", proof: "A certified copy, no older than the bank allows", owner: "Sam Reyes", backup: "Priya Natarajan", review: "January 13", deep: 46 },
  { what: "Peter’s yes", from: "Peter Greer", came: "His email agreeing to the price.", proof: "An email that agrees to the price with the credit taken off", owner: "Sam Reyes", backup: "Priya Natarajan", review: "Tuesday, January 19", deep: 18 },
  { what: "Tank credit", from: "the buyers’ lawyer", came: "The change to the contract, signed by both buyers.", proof: "Both buyers’ signatures on the $6,000 credit for the old oil tank", owner: "Priya Natarajan", backup: "Sam Reyes", review: "Wednesday, January 20", deep: 42 },
  { what: "Buyers’ loan", from: "the buyers’ bank", came: "The bank’s letter. The loan is ready.", proof: "The bank’s letter that the loan is ready to close", owner: "Priya Natarajan", backup: "Sam Reyes", review: "Friday, January 22", deep: 28 },
];
const TODAY = "today";
const COUNT = ["", "One", "Two", "Three", "Four", "Five", "Six"];

/* The key is drawn 1000 long and 260 tall: its head at the left, its blade to the right. */
const FIRST = 356;
const GAP = 106;
const TOP = 92;
const at = (i: number) => FIRST + i * GAP;

function Key({ inn, on }: { inn: (string | undefined)[]; on: number }) {
  const all = inn.every(Boolean);
  return (
    <svg aria-hidden="true" viewBox="0 0 1000 260" className={clsx("key-art", all && "is-whole")}>
      {[6, 0].map((down) => (
        <g key={down} transform={`translate(0 ${down})`} className={down ? "key-edge" : "key-face"}>
          <path d="M130 16L229 73V187L130 244L31 187V73Z" strokeWidth="26" strokeLinejoin="round" />
          <path d="M236 82H272V178H236Z" strokeWidth="10" strokeLinejoin="round" />
          <path d={`M270 ${TOP}H944L984 126C988 130 988 136 984 140L952 176H270Z`} />
        </g>
      ))}
      <path d="M284 146H930" className="key-groove" />
      <path d="M284 160H936" className="key-groove is-thin" />
      <circle cx="52" cy="130" r="17" className="key-hole" />
      <image href="/brand/spector-logo-white.png" x="82" y="76" width="108" height="108" className="key-mark" />
      {PAPERS.map((p, i) => {
        const x = at(i);
        const cut = `M${x - 30 - p.deep * 0.25} ${TOP - 1}L${x - 11} ${TOP + p.deep}H${x + 11}L${x + 30 + p.deep * 0.25} ${TOP - 1}Z`;
        return (
          <g key={p.what} className={clsx("key-cut", inn[i] && "is-in", i === on && "is-on")}>
            <path d={cut} className="key-gone" />
            <path d={cut.slice(0, -1)} className="key-plan" />
          </g>
        );
      })}
    </svg>
  );
}

export function ClosingKey() {
  const [inn, setInn] = useState<(string | undefined)[]>(() => PAPERS.map((p) => p.on));
  const [on, setOn] = useState(3);
  const p = PAPERS[on]!;
  const out = inn.filter((d) => !d).length;
  const came = inn[on];
  /** Cut this one, and turn to the next one that's out. */
  const received = () => {
    const next = inn.map((d, i) => (i === on ? TODAY : d));
    setInn(next);
    const after = PAPERS.map((_, k) => (on + 1 + k) % PAPERS.length).find((k) => !next[k]);
    if (after !== undefined) setOn(after);
  };
  const again = () => {
    setInn(PAPERS.map((one) => one.on));
    setOn(3);
  };
  return (
    <div className="key">
      <p className="key-when">
        3 Orchard Lane <span>closes on Friday, January 29</span>
      </p>
      <div className="key-bench">
        <Key inn={inn} on={on} />
        <ol className="key-papers">
          {PAPERS.map((one, i) => (
            <li key={one.what} style={{ "--at": at(i) / 1000, "--deep": (TOP + one.deep) / 260 } as CSSProperties}>
              <button type="button" aria-pressed={i === on} onClick={() => setOn(i)} className={clsx(inn[i] && "is-in")}>
                {one.what}
                <small>{inn[i] ? (inn[i] === TODAY ? "In today" : `In on ${inn[i]!.replace("January", "Jan.")}`) : "Waiting"}</small>
              </button>
            </li>
          ))}
        </ol>
      </div>
      <div className="key-more">
        <div role="status">
          <p>{out === 0 ? "Everything’s in. Helen can hand over the keys." : came ? `${p.what}, from ${p.from}.` : `Waiting for ${p.what === "Peter’s yes" ? "Peter’s yes" : `the ${p.what.toLowerCase()}, from ${p.from}`}.`}</p>
          <p>{out === 0 ? "Six papers, six cuts, and a note of who chased each one." : came ? p.came : `${COUNT[out]} to go before the closing.`}</p>
        </div>
        <dl>
          <div>
            <dt>Proof required</dt>
            <dd>{p.proof}</dd>
          </div>
          <div>
            <dt>Owner</dt>
            <dd>
              {p.owner}, backed up by {p.backup}
            </dd>
          </div>
          <div>
            <dt>{came ? "Received" : "Review"}</dt>
            <dd>{came ? (came === TODAY ? "Today" : came) : p.review}</dd>
          </div>
        </dl>
        {out === 0 ? (
          <button type="button" onClick={again} className={siteButton("secondary")}>
            Start over
          </button>
        ) : (
          <button type="button" onClick={received} disabled={Boolean(came)} className={siteButton("primary", "disabled:invisible")}>
            It came in
          </button>
        )}
      </div>
    </div>
  );
}
