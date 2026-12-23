"use client";

import { clsx } from "clsx";
import { ChevronDown, Minus, Plus } from "lucide-react";
import { createContext, useContext, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { forward, lay, NAMES, NEIGHBOURS, path, see, type Camera } from "./land";
import { AS_DEEDED, callsOf, deed, LOT } from "./lot";
import { closure, corners, sayBearing, sayFeet, type Point } from "./survey";
import { useGlide } from "./use-glide";

/*
 * The lot the real estate page is about. Its deed is five lines; the hero draws them on the ground, and the checker further
 * down starts from the same words.
 */

interface Lot {
  feet: number[];
  /** The line the hero's bar is about. */
  line: number;
  pick: (line: number) => void;
  set: (feet: number) => void;
  putBack: () => void;
  text: string;
}
const LotContext = createContext<Lot | null>(null);

export function ALot({ children }: { children: ReactNode }) {
  const [feet, setFeet] = useState<number[]>(AS_DEEDED);
  const [line, setLine] = useState(3);
  const value = useMemo<Lot>(
    () => ({
      feet,
      line,
      pick: setLine,
      set: (n) => setFeet((was) => was.map((f, i) => (i === line ? n : f))),
      putBack: () => setFeet(AS_DEEDED),
      text: deed(feet),
    }),
    [feet, line],
  );
  return <LotContext value={value}>{children}</LotContext>;
}
export function useLot(): Lot {
  const got = useContext(LotContext);
  if (!got) throw new Error("useLot outside ALot");
  return got;
}

const CAMERA: Camera = { x: 1012, y: 432, scale: 2.02, tilt: 50, turn: 24, far: 660, middle: [132, 98] };
const at = see(CAMERA);
const STAKE = 21;
/** How high a sign's top is over the ground. */
const SIGN = 76;
const OUT = 8;
const LETTERS = 12.5;

/** The ground around the lot never changes. */
const AROUND = NEIGHBOURS.map((l) => path(l.map((p) => at(p[0], p[1])))).join("");
const WORDS = NAMES.map((n) => ({ ...n, turn: lay(at, n.at[0], n.at[1], forward(at, n.at[0], n.at[1], n.toward) ? n.toward : n.toward + 180) }));

const p1 = (n: number) => Math.round(n * 10) / 10;

function Stake({ on, i, children }: { on: Point; i: number; children?: ReactNode }) {
  const [x, y] = at(on[0], on[1]);
  const [, top] = at(on[0], on[1], STAKE);
  const h = children ? SIGN : p1(y - top);
  const [sx, sy] = at(on[0] + 13, on[1] + 9);
  return (
    <g transform={`translate(${p1(x)} ${p1(y)})`} className="land-stake" style={{ "--i": i } as CSSProperties}>
      <path d={`M0 0L${p1(sx - x)} ${p1(sy - y)}`} className="land-shade" />
      <circle r="4.6" className="land-pin" />
      <g className="land-post">
        <path d={`M0 0V${-h}`} />
        {children ?? <path d={`M0 ${-h}L17 ${-h + 5.5}L0 ${-h + 11}Z`} className="land-flag" />}
      </g>
    </g>
  );
}

/** A sign on a stake, flying away from the lot or over it. */
function Sign({ up, words, over }: { up: number; words: string; over?: boolean }) {
  const w = words.length * 7.4 + 24;
  return (
    <g transform={`translate(0 ${-up})`} className={clsx("land-sign", over && "is-off")}>
      {/* On a small screen the sign is larger, and stands above the length beside it. */}
      <path d="M0 0V-40" className="land-taller" />
      <g>
        <rect width={w} height={30} rx={3} />
        <text x={w / 2} y={20.2} textAnchor="middle">
          {words}
        </text>
      </g>
    </g>
  );
}

function Land() {
  const { feet, line, pick } = useLot();
  const shown = useGlide(feet);
  const calls = callsOf(shown);
  const points = corners(calls);
  const { miss, closes } = closure(calls);
  const end = points.at(-1)!;
  const [ex, ey] = at(end[0], end[1]);
  const [ox, oy] = at(0, 0);
  return (
    <svg aria-hidden="true" viewBox="0 0 1440 900" className="land">
      <defs>
        {/* The land fades out under the headline. */}
        <radialGradient id="land-clear" gradientUnits="userSpaceOnUse" cx="1040" cy="470" r="900" gradientTransform="matrix(1 0 0 0.8 0 94)">
          <stop offset="0.42" stopColor="#fff" />
          <stop offset="0.86" stopColor="#fff" stopOpacity="0.1" />
        </radialGradient>
        <mask id="land-mask" maskUnits="userSpaceOnUse" x="-400" y="-400" width="2400" height="1800">
          <rect x="-400" y="-400" width="2400" height="1800" fill="url(#land-clear)" />
        </mask>
      </defs>
      <path d={AROUND} mask="url(#land-mask)" className="land-around" />
      <g className="land-names" mask="url(#land-mask)">
        {WORDS.map((w, i) => (
          <text key={i} transform={w.turn} fontSize={w.size}>
            {w.words}
          </text>
        ))}
      </g>
      <path d={path(points.map((p) => at(p[0], p[1])), true)} className={clsx("land-lot", !closes && "is-open")} />
      <text transform={lay(at, 118, 108, 96.33)} fontSize="21" textAnchor="middle" className="land-title">
        3 Orchard Lane
      </text>
      {LOT.map((l, i) => {
        const a = points[i]!;
        const b = points[i + 1]!;
        const d = path([at(a[0], a[1]), at(b[0], b[1])]);
        const fwd = forward(at, a[0], a[1], l.azimuth);
        // The boundary runs clockwise, so outside is on its left. Words that read backward along it stand a line further out.
        const off = fwd ? OUT : OUT + LETTERS * 0.72;
        const t = (l.azimuth * Math.PI) / 180;
        const mid: Point = [(a[0] + b[0]) / 2 - Math.cos(t) * off, (a[1] + b[1]) / 2 + Math.sin(t) * off];
        return (
          <g key={i} className={clsx("land-line", i === line && "is-on")} style={{ "--i": i } as CSSProperties} onClick={() => pick(i)}>
            <path d={d} className="land-hit" />
            <path d={d} pathLength={1} className="land-side" />
            <text transform={lay(at, mid[0], mid[1], fwd ? l.azimuth : l.azimuth + 180)} textAnchor="middle" className="land-length">
              {/* A short side has room for its length alone. */}
              {l.feet > 100 ? <tspan className="land-bearing">{sayBearing(l.azimuth)}</tspan> : null}
              <tspan dx={l.feet > 100 ? 5 : 0}>{sayFeet(shown[i]!)}</tspan>
            </text>
          </g>
        );
      })}
      {!closes && <path d={`M${p1(ex)} ${p1(ey)}L${p1(ox)} ${p1(oy)}`} className="land-gap" />}
      {points.slice(1, 5).map((p, i) => (
        <Stake key={i} on={p} i={i + 1} />
      ))}
      <Stake on={points[0]!} i={0}>
        <Sign up={SIGN} words="Point of beginning" />
      </Stake>
      {!closes && (
        <Stake on={end} i={5}>
          <Sign up={SIGN} words={`Misses by ${sayFeet(miss)} feet`} over />
        </Stake>
      )}
    </svg>
  );
}

const STEP = 5;

function OneLine() {
  const { feet, line, pick, set, putBack } = useLot();
  const now = feet[line]!;
  const [typed, setTyped] = useState<string | null>(null);
  const { closes, miss, acres } = closure(callsOf(feet));
  const changed = feet.some((f, i) => f !== AS_DEEDED[i]);
  const to = (n: number) => {
    setTyped(null);
    set(Math.round(Math.min(900, Math.max(5, n)) * 100) / 100);
  };
  return (
    <div className="land-tool">
      <div role="group" aria-label="One line of the deed" className="land-bar">
        <span className="land-pick">
          <select
            aria-label="Which line"
            value={line}
            onChange={(e) => {
              setTyped(null);
              pick(Number(e.target.value));
            }}
          >
            {LOT.map((l, i) => (
              <option key={i} value={i}>
                {l.says}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden="true" />
        </span>
        <span className="land-feet">
          <button type="button" aria-label={`${STEP} feet shorter`} onClick={() => to(now - STEP)}>
            <Minus aria-hidden="true" />
          </button>
          <input
            aria-label="Its length in feet"
            inputMode="decimal"
            value={typed ?? now.toFixed(2)}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              const raw = e.target.value.replace(/[^\d.]/g, "").slice(0, 7);
              setTyped(raw);
              const n = Number(raw);
              if (raw && n >= 5 && n <= 900) set(n);
            }}
            onBlur={() => setTyped(null)}
          />
          <span aria-hidden="true">feet</span>
          <button type="button" aria-label={`${STEP} feet longer`} onClick={() => to(now + STEP)}>
            <Plus aria-hidden="true" />
          </button>
        </span>
      </div>
      <p className="land-say">
        <span role="status">{closes ? `It closes, with ${acres.toFixed(2)} acres inside.` : `It misses the beginning by ${sayFeet(miss)} feet.`}</span>
        {changed ? (
          <button type="button" onClick={putBack}>
            Put it back
          </button>
        ) : null}
      </p>
    </div>
  );
}

export function LandHero({ children }: { children: ReactNode }) {
  return (
    <div className="land-hero-in">
      <Land />
      {children}
      <OneLine />
    </div>
  );
}
