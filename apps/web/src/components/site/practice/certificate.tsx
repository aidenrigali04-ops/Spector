"use client";

import { clsx } from "clsx";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useState, type CSSProperties, type ReactNode } from "react";
import { DEAL, money, owners, percents, STEPS, told, trouble, type Deal, type Owner, type Step } from "./shares";

/*
 * A stock certificate, cut into one strip for each owner. Every paper the company signs cuts it again, and the numbers
 * in that paper can be changed. The engraving is drawn from code; the words on it are type, so each strip carries the
 * whole sheet and shows its own part.
 */

const PAPERS: Record<Step, { tab: string; free: string; slug: string }> = {
  charter: { tab: "Incorporation", free: "certificate of incorporation", slug: "certificate-of-incorporation" },
  founders: { tab: "Founders’ shares", free: "founder stock agreement", slug: "founder-stock-purchase" },
  plan: { tab: "Option plan", free: "stock option plan", slug: "stock-option-plan" },
  safe: { tab: "SAFE", free: "SAFE", slug: "safe" },
  round: { tab: "First round", free: "term sheet", slug: "seed-term-sheet" },
};
const WHO: Record<Owner["id"], string> = { nobody: "Nobody yet", first: "Kai", second: "June", pool: "Options", safe: "Angel", round: "Fathom" };

/** $1,500,000 as a person types it: 1500000, 1.5m, 1,500k. */
function amount(typed: string): number | null {
  const m = typed.replace(/[$,%\s]/g, "").match(/^(\d*\.?\d+)(k|m)?/i);
  return m ? Math.round(Number(m[1]) * ({ k: 1e3, m: 1e6 }[m[2]?.toLowerCase() ?? ""] ?? 1) * 100) / 100 : null;
}

/** A letter's width in the page's type, in ems, so the field is as wide as what's in it. */
const wide = (c: string) => (/[,.]/.test(c) ? 0.27 : /[%m]/i.test(c) ? 0.9 : 0.645);

function Blank({ label, value, onChange, percent, step }: { label: string; value: number; onChange: (n: number) => void; percent?: boolean; step: number }) {
  const [typed, type] = useState<string | null>(null);
  const shown = typed ?? (percent ? `${value}%` : money(value));
  return (
    <input
      aria-label={label}
      value={shown}
      inputMode={percent ? "decimal" : "text"}
      autoComplete="off"
      maxLength={14}
      style={{ width: `${Math.max(1.9, [...shown].reduce((n, c) => n + wide(c), 0.6))}em` }}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        type(e.target.value);
        onChange(amount(e.target.value) ?? 0);
      }}
      onBlur={() => type(null)}
      onKeyDown={(e) => {
        const by = { ArrowUp: step, ArrowDown: -step }[e.key];
        if (!by) return;
        e.preventDefault();
        type(null);
        onChange(Math.max(step, value + by));
      }}
    />
  );
}

function Sentence({ at, deal, set }: { at: Step; deal: Deal; set: (part: Partial<Deal>) => void }): ReactNode {
  if (at === "charter") return "The state accepts the charter. The company can issue 10,000,000 shares.";
  if (at === "founders")
    return (
      <>
        Kai buys <Blank label="Kai’s part of the founders’ shares, in percent" value={deal.first} onChange={(first) => set({ first })} percent step={1} /> of the founders’ shares and June buys the rest.
      </>
    );
  if (at === "plan")
    return (
      <>
        The board sets aside <Blank label="The option plan’s part of the company, in percent" value={deal.pool} onChange={(pool) => set({ pool })} percent step={1} /> for the people they’ll hire.
      </>
    );
  if (at === "safe")
    return (
      <>
        An angel puts in <Blank label="The money on the SAFE" value={deal.angel} onChange={(angel) => set({ angel })} step={50_000} /> on a SAFE with a <Blank label="The SAFE’s valuation cap" value={deal.cap} onChange={(cap) => set({ cap })} step={250_000} /> cap.
      </>
    );
  return (
    <>
      Fathom Ventures puts in <Blank label="The money in the round" value={deal.round} onChange={(round) => set({ round })} step={250_000} />. Without it the company is worth <Blank label="What the company is worth before the money" value={deal.pre} onChange={(pre) => set({ pre })} step={500_000} />.
    </>
  );
}

/** Its words are drawn from attributes: every strip carries all of them, and nobody needs to hear them five times. */
function Sheet() {
  return (
    <span className="own-sheet">
      <span className="own-line is-state" data-t="Incorporated in Delaware" />
      <span className="own-line is-name" data-t="Tidewater Robotics, Inc." />
      <span className="own-line is-kind" data-t="Common stock" />
      <span className="own-line is-count" data-t="Ten million shares" />
      <span className="own-seal" data-t="No. 1" />
      <span className="own-seal is-right" data-t="10m" />
      <span className="own-sign" data-t="President">
        <b data-t="Kai Lindqvist" />
      </span>
      <span className="own-sign is-right" data-t="Secretary">
        <b data-t="June Halloran" />
      </span>
    </span>
  );
}

/** The strips as drawn: one too thin to see is drawn a little wider than it is. */
const LEAST = 0.04;
const TILT = [-0.5, 0.4, -0.35, 0.6, -0.45];

export function Certificate() {
  const [at, setAt] = useState<Step>("safe");
  const [deal, setDeal] = useState<Deal>(DEAL);
  // The last numbers that worked, which is what stays cut while a new one is being typed.
  const [held, setHeld] = useState<Deal>(DEAL);
  const place = STEPS.indexOf(at);
  const wrong = trouble(deal, at);
  const { say, why } = told(held, at);
  const list = owners(held, at);
  const says = percents(list);

  const drawn = list.map((o) => Math.max(LEAST, o.share));
  const all = drawn.reduce((a, b) => a + b, 0);
  const strips = list.map((o, i) => {
    const w = drawn[i]! / all;
    const x = drawn.slice(0, i).reduce((a, b) => a + b, 0) / all;
    return { ...o, w, x, thin: w < 0.066, end: x > 0.86 };
  });

  const set = (part: Partial<Deal>) => {
    const next = { ...deal, ...part };
    setDeal(next);
    if (!trouble(next, at)) setHeld(next);
  };
  const go = (to: Step) => {
    setDeal(held);
    setAt(to);
  };

  return (
    <div className="own">
      <ol className="own-steps">
        {STEPS.map((s, i) => (
          <li key={s} className={clsx(i <= place && "is-done")}>
            <button type="button" aria-current={s === at ? "step" : undefined} onClick={() => go(s)}>
              {PAPERS[s].tab}
            </button>
          </li>
        ))}
      </ol>
      <p className="own-say">
        <Sentence at={at} deal={deal} set={set} />
      </p>

      <ul className="own-strips" aria-label="Who owns the company" style={{ "--gaps": strips.length - 1 } as CSSProperties}>
        {strips.map((o, i) => (
          <li key={o.id} className={clsx("own-strip", o.thin && "is-thin", o.thin && strips[i - 1]?.thin && "is-higher", o.end && "is-end")} style={{ "--x": o.x, "--w": o.w, "--i": i, "--r": `${TILT[i]}deg` } as CSSProperties}>
            <span aria-hidden="true" className="own-cut">
              <Sheet />
            </span>
            <span className="own-who">
              {WHO[o.id]} <b>{o.id === "nobody" ? "" : `${says[i]}%`}</b>
            </span>
          </li>
        ))}
      </ul>

      <div className="own-foot">
        <div role="status" className="own-told">
          <p>{wrong ?? say}</p>
          <p>{wrong ? "The certificate stays as it was until the numbers work." : why}</p>
        </div>
        <div className="own-go">
          {place > 0 ? (
            <button type="button" className="own-back" onClick={() => go(STEPS[place - 1]!)} aria-label="Paper before this one">
              <ChevronLeft aria-hidden="true" />
            </button>
          ) : null}
          <button type="button" className="own-next" onClick={() => go(STEPS[(place + 1) % STEPS.length]!)}>
            {place === STEPS.length - 1 ? "Start over" : "Sign the next paper"}
          </button>
          <Link href={`/legal-templates/${PAPERS[at].slug}`}>Open the free {PAPERS[at].free}</Link>
        </div>
      </div>
    </div>
  );
}
