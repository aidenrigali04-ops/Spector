"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import type { FeeId } from "./areas";

const TABS: Record<FeeId, { name: string; says: string }> = {
  hourly: { name: "By the hour", says: "You pay for the time they spend." },
  retainer: { name: "Money up front", says: "They hold it, and bill against it." },
  flat: { name: "One price", says: "Agreed before they start." },
  contingency: { name: "A share", says: "Of what you recover. Nothing if you don’t." },
};

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const share = (n: number) => ({ flexGrow: n, flexBasis: 0 }) as CSSProperties;

/** How this kind of lawyer usually charges, each way worked through with a number you can move. All of them are examples. */
export function Costs({ fees }: { fees: readonly FeeId[] }) {
  const [shown, show] = useState<FeeId>(fees[0]!);
  const Example = { hourly: Hourly, retainer: UpFront, flat: OnePrice, contingency: Share }[shown];
  return (
    <div className="costs">
      {fees.length > 1 ? (
        <fieldset className="cost-tabs">
          <legend className="sr-only">Ways to charge</legend>
          {fees.map((f) => (
            <label key={f} className="cost-tab">
              <input type="radio" name="fee-way" value={f} checked={f === shown} onChange={() => show(f)} className="sr-only" />
              <b>{TABS[f].name}</b>
              <span>{TABS[f].says}</span>
            </label>
          ))}
        </fieldset>
      ) : null}
      <div className="cost-panel">
        {fees.length > 1 ? null : (
          <p className="cost-one">
            <b>{TABS[shown].name}.</b> {TABS[shown].says}
          </p>
        )}
        <Example />
      </div>
    </div>
  );
}

function Figure({ amount, children }: { amount: number; children: ReactNode }) {
  return (
    <p className="cost-figure">
      <b>{money(amount)}</b>
      <span>{children}</span>
    </p>
  );
}

/** An hour as the ten parts it's billed in. The last part you start is billed whole. */
function Hourly() {
  const [minutes, set] = useState(20);
  const parts = Math.ceil(minutes / 6);
  const rate = 300;
  const price = (parts * rate) / 10;
  return (
    <>
      <Figure amount={price}>
        for {minutes} {minutes === 1 ? "minute" : "minutes"}, at {money(rate)} an hour
      </Figure>
      <div aria-hidden="true" className="cost-hour">
        {Array.from({ length: 10 }, (_, i) => (
          <i key={i} data-billed={i < parts ? "" : undefined}>
            <span style={{ width: `${Math.min(1, Math.max(0, minutes / 6 - i)) * 100}%` }} />
          </i>
        ))}
      </div>
      <label className="cost-slide">
        <span>A call or an email that takes</span>
        <input type="range" className="scrub" min={1} max={60} value={minutes} onChange={(e) => set(Number(e.target.value))} aria-valuetext={`${minutes} minutes, billed as ${parts * 6}: ${money(price)}`} />
      </label>
      <p className="cost-says">
        Many count time in tenths of an hour, so {minutes} {minutes === 1 ? "minute" : "minutes"} is billed as {parts * 6}. Save your questions up for one call.
      </p>
    </>
  );
}

const BILLS = [
  { month: "March", amount: 900 },
  { month: "April", amount: 1200 },
  { month: "May", amount: 600 },
];

/** What's paid up front going down as the work is billed. */
function UpFront() {
  const paid = 3000;
  const [months, set] = useState(1);
  const left = paid - BILLS.slice(0, months).reduce((sum, b) => sum + b.amount, 0);
  const when = months === 0 ? "the day you pay it" : months === BILLS.length ? "when the work is done" : `after ${BILLS[months - 1]!.month}’s bill`;
  return (
    <>
      <Figure amount={left}>
        left of {money(paid)}, {when}
      </Figure>
      <div aria-hidden="true" className="cost-bar">
        <i data-tone="yours" style={share(left)}>
          {left >= 900 ? "Still yours" : null}
        </i>
        {BILLS.slice(0, months)
          .reverse()
          .map((b) => (
            <i key={b.month} data-tone="billed" style={share(b.amount)}>
              {b.month}
              <small>{money(b.amount)}</small>
            </i>
          ))}
      </div>
      <label className="cost-slide">
        <span>Bills so far</span>
        <input type="range" className="scrub" min={0} max={BILLS.length} value={months} onChange={(e) => set(Number(e.target.value))} aria-valuetext={`${months}: ${money(left)} left`} />
      </label>
      <p className="cost-says">What isn&rsquo;t used should come back to you. Ask when you&rsquo;d have to add more, and how you&rsquo;d see each bill.</p>
    </>
  );
}

const EXTRAS = [
  { id: "filing", name: "The court’s or the government’s own fee", amount: 400 },
  { id: "more", name: "Work the price leaves out, like a trial", amount: 4500 },
] as const;

/** One price, and what it doesn't cover. */
function OnePrice() {
  const base = 1800;
  const [on, setOn] = useState<readonly string[]>([]);
  const total = base + EXTRAS.reduce((sum, x) => sum + (on.includes(x.id) ? x.amount : 0), 0);
  return (
    <>
      <Figure amount={total}>{on.length === 0 ? "agreed before the work starts" : "with what the price left out"}</Figure>
      <div aria-hidden="true" className="cost-bar">
        <i data-tone="yours" style={share(base)}>
          The price
          <small>{money(base)}</small>
        </i>
        {EXTRAS.map((x) => (
          <i key={x.id} data-tone={on.includes(x.id) ? "extra" : "maybe"} style={share(on.includes(x.id) ? Math.max(x.amount, 700) : 420)}>
            {on.includes(x.id) ? <small>{money(x.amount)}</small> : null}
          </i>
        ))}
      </div>
      <fieldset className="cost-extras">
        <legend>Then add</legend>
        {EXTRAS.map((x) => (
          <label key={x.id}>
            <input type="checkbox" checked={on.includes(x.id)} onChange={(e) => setOn(e.target.checked ? [...on, x.id] : on.filter((id) => id !== x.id))} />
            {x.name}
          </label>
        ))}
      </fieldset>
      <p className="cost-says">Ask for the price in writing, with a list of what it doesn&rsquo;t cover.</p>
    </>
  );
}

/** What you recover, split three ways. When the costs come out changes what's left. */
function Share() {
  const costs = 3000;
  const [won, setWon] = useState(60000);
  const [first, setFirst] = useState(false);
  const theirs = Math.round((first ? won - costs : won) / 3);
  const yours = won - theirs - costs;
  return (
    <>
      <Figure amount={yours}>is yours, of {money(won)}</Figure>
      <div aria-hidden="true" className="cost-bar">
        <i data-tone="yours" style={share(yours)}>
          Yours
        </i>
        <i data-tone="billed" style={share(theirs)}>
          Their third
          <small>{money(theirs)}</small>
        </i>
        <i data-tone="extra" style={share(Math.max(costs, won * 0.085))}>
          Costs
          <small>{money(costs)}</small>
        </i>
      </div>
      <label className="cost-slide">
        <span>The case settles for</span>
        <input type="range" className="scrub" min={10000} max={200000} step={5000} value={won} onChange={(e) => setWon(Number(e.target.value))} aria-valuetext={`${money(won)}: ${money(theirs)} to them, ${money(yours)} to you`} />
      </label>
      <fieldset className="cost-order">
        <legend>Costs come out</legend>
        {[false, true].map((before) => (
          <label key={String(before)}>
            <input type="radio" name="costs-first" checked={first === before} onChange={() => setFirst(before)} className="sr-only" />
            {before ? "Before their share" : "After their share"}
          </label>
        ))}
      </fieldset>
      <p className="cost-says">Costs are things like records, experts and filing fees. Which comes out first is worth asking: it changes what you keep.</p>
    </>
  );
}
