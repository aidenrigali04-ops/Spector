"use client";

import { clsx } from "clsx";
import { Minus, Plus } from "lucide-react";
import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { HIGHEST, precedent, sayMonths, SIGNED, TOP } from "./high-water";

/*
 * A tide staff in the harbor: each contract the client has signed is a mark on it, and the water stands where the new
 * draft does. Drag the float, move the slider or press a mark. Everything under the water is drawn twice, once dry and
 * once wet, so a name changes color exactly where the surface cuts it.
 */

const M = 20;
const WIDE = 100;

/** An enameled gauge: a bar for every other month, a block of six on each side in turn, and a number at each six. */
function Gauge() {
  const blocks = Array.from({ length: TOP / 6 }, (_, k) => {
    const top = (TOP - 6 * (k + 1)) * M;
    const left = k % 2 === 0;
    const edge = left ? 6 : WIDE - 16;
    const bars = [0, 2, 4].map((i) => `M${left ? 6 : WIDE - 46} ${top + (i + 1) * M}h40v${M}h-40z`).join("");
    return `M${edge} ${top + M}h10v${M * 5}h-10z${bars}`;
  });
  return (
    <svg viewBox={`0 0 ${WIDE} ${TOP * M}`} preserveAspectRatio="none" className="tide-gauge">
      <rect width={WIDE} height={TOP * M} fill="#fcfdff" />
      <path d={blocks.join("")} fill="#14284a" />
      {[12, 24].map((n) => (
        <path key={n} d={`M0 ${(TOP - n) * M}h${WIDE}`} stroke="#b9c7de" strokeWidth="1.5" />
      ))}
      {Array.from({ length: TOP / 6 }, (_, k) => 6 * (k + 1)).map((n, k) => (
        <text key={n} x={k % 2 === 0 ? 73 : 27} y={(TOP - n) * M + 39} textAnchor="middle">
          {n}
        </text>
      ))}
      {[4, TOP * M - 4 - 12].flatMap((y) => [14, WIDE - 14].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y + 6} r="3.4" fill="#8fa3c4" />))}
    </svg>
  );
}

function Staff() {
  return (
    <span className="tide-post">
      <Gauge />
    </span>
  );
}

function Marks({ on, onPick }: { on: string; onPick?: (months: number) => void }) {
  return SIGNED.map((s) => {
    const inside = (
      <>
        <span>{s.who}</span>
        <span>
          {s.months}
          {s === HIGHEST ? <i className="max-sm:hidden">, the highest yet</i> : null}
        </span>
      </>
    );
    const props = { className: clsx("tide-mark", s.who === on && "is-on"), style: { "--n": s.months } as CSSProperties };
    // The dry ones can be pressed; under water it's the same words again.
    return onPick ? (
      <button key={s.who} type="button" tabIndex={-1} onClick={() => onPick(s.months)} {...props}>
        {inside}
      </button>
    ) : (
      <span key={s.who} {...props}>
        {inside}
      </span>
    );
  });
}

function Float({ months }: { months: number }) {
  return (
    <span className="tide-float">
      <svg viewBox="-60 -118 120 160">
        <path d="M0-24V-108" stroke="#14284a" strokeWidth="3.500" strokeLinecap="round" />
        <path d="M1.500-107 52-98C46-90 46-84 52-76L1.500-68Z" fill="#fff" />
        <text x="24" y="-80" textAnchor="middle">
          {months}
        </text>
        <radialGradient id="tide-ball" cx="0.34" cy="0.3" r="0.85">
          <stop offset="0.35" stopColor="#fff" />
          <stop offset="1" stopColor="#a9c2f0" />
        </radialGradient>
        <path d="M-31 2A31 31 0 0 1 31 2C20 7-20 7-31 2Z" fill="url(#tide-ball)" />
        <path d="M-31 2C-20 7 20 7 31 2A31 31 0 0 1-31 2Z" fill="#0d3fc4" />
        <path d="M-7-28H7V-24H-7Z" fill="#14284a" />
      </svg>
    </span>
  );
}

export function Tide() {
  const [months, setMonths] = useState(18);
  const [held, setHeld] = useState(false);
  const scene = useRef<HTMLDivElement>(null);
  const p = precedent(months);
  const go = (n: number) => setMonths(Math.min(TOP, Math.max(1, Math.round(n))));

  function follow(e: PointerEvent<HTMLElement>) {
    const box = scene.current!.querySelector(".tide-post .tide-gauge")!.getBoundingClientRect();
    go(((box.bottom - e.clientY) / box.height) * TOP);
  }

  return (
    <div className="tide" style={{ "--at": months } as CSSProperties}>
      <div className="tide-ask">
        <label htmlFor="tide-level">The new draft caps Tidewater’s liability at</label>
        <div className="tide-set">
          <p aria-hidden="true">
            <b>{months}</b> {months === 1 ? "month" : "months"} of fees
          </p>
          <span>
            <button type="button" onClick={() => go(months - 1)} aria-label="One month less">
              <Minus aria-hidden="true" />
            </button>
            <button type="button" onClick={() => go(months + 1)} aria-label="One month more">
              <Plus aria-hidden="true" />
            </button>
          </span>
        </div>
        <input id="tide-level" type="range" min={1} max={TOP} value={months} aria-valuetext={`${sayMonths(months)} of fees`} onChange={(e) => go(Number(e.target.value))} />
      </div>

      <div
        ref={scene}
        aria-hidden="true"
        className={clsx("tide-scene", held && "is-held")}
        onPointerDown={(e) => {
          const float = (e.target as HTMLElement).closest(".tide-float");
          // A finger on the picture scrolls the page; on the float it moves the water.
          if (!float && (e.pointerType !== "mouse" || (e.target as HTMLElement).closest(".tide-mark"))) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          setHeld(true);
          follow(e);
        }}
        onPointerMove={(e) => held && follow(e)}
        onPointerUp={() => setHeld(false)}
        onPointerCancel={() => setHeld(false)}
      >
        <Staff />
        <Marks on={p.from.who} onPick={go} />
        <span className="tide-water">
          <span className="tide-wet">
            <Staff />
          </span>
          {/* eslint-disable-next-line @next/next/no-img-element -- one small picture at one size. */}
          <img src="/site/scenes/under.webp" alt="" width={1600} height={1000} loading="lazy" decoding="async" draggable={false} />
          <span className="tide-wet is-words">
            <Marks on={p.from.who} />
          </span>
        </span>
        <svg viewBox="0 0 2400 24" preserveAspectRatio="none" className="tide-top">
          <linearGradient id="tide-skin" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0.35" stopColor="#a8cdff" />
            <stop offset="1" stopColor="#7db3ff" stopOpacity="0" />
          </linearGradient>
          <path d={`M0 24V12${Array.from({ length: 12 }, (_, i) => `q50 ${i % 2 ? -7 : -11} 100 0t100 0`).join("")}V24Z`} />
          <path d={`M0 12${Array.from({ length: 12 }, (_, i) => `q50 ${i % 2 ? -7 : -11} 100 0t100 0`).join("")}`} />
        </svg>
        <Float months={months} />
      </div>

      <div className="tide-chat">
        <p className="tide-q">Has Tidewater agreed to {sayMonths(months)} before?</p>
        <div role="status">
          <p className="tide-a">{p.say}</p>
          <p className="tide-words">“{p.from.words}”</p>
          <p className="tide-src">
            Master services agreement with {p.from.who}, {p.from.year}, section {p.from.section}
          </p>
        </div>
      </div>
    </div>
  );
}
