"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { siteButton } from "../buttons";
import { useLot } from "./land-hero";
import { FARM } from "./lot";
import { attempt, clearest, clockwise, fit, judge, nth, sayArea, square, type Plan } from "./plan";
import { corners, sayBearing, sayFeet, type Point } from "./survey";
import { useGlide } from "./use-glide";

/*
 * Paste a legal description and see whether its last line comes home. The words stay in the page: what was read is marked
 * in them, the walk is drawn beside them, and a line picked in one lights up in the other.
 */

const DEED = "warranty-deed";
const KEPT = `spector:template:${DEED}`;

/* The words ----------------------------------------------------------------------------------------------------------- */

interface Mark {
  from: number;
  to: number;
  /** The line it belongs to, "tie" for the way to the first corner, or null for words that gave no numbers. */
  call: number | "tie" | null;
}
function marksIn(plan: Plan): Mark[] {
  const { calls, ties, unread } = plan.reading;
  const marks: Mark[] = unread.map(([from, to]) => ({ from, to, call: null }));
  for (const [list, own] of [[calls, true], [ties, false]] as const)
    list.forEach((c, i) => {
      const [a, b] = c.bearing[0] < c.distance[0] ? [c.bearing, c.distance] : [c.distance, c.bearing];
      const call = own ? i : ("tie" as const);
      // Side by side, a bearing and its length are one mark.
      if (b[0] - a[1] <= 3) marks.push({ from: a[0], to: b[1], call });
      else marks.push({ from: a[0], to: a[1], call }, { from: b[0], to: b[1], call });
    });
  return marks.sort((a, b) => a.from - b.from);
}

/** The words as they're seen, under the field they're typed in. */
function Seen({ text, plan, on }: { text: string; plan: Plan; on: number | null }) {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of marksIn(plan)) {
    if (m.from < at) continue;
    out.push(text.slice(at, m.from));
    out.push(
      <mark key={m.from} className={clsx(m.call === null ? "is-lost" : m.call === "tie" ? "is-tie" : m.call === on && "is-on")}>
        {text.slice(m.from, m.to)}
      </mark>,
    );
    at = m.to;
  }
  out.push(text.slice(at));
  // A last empty line still takes a line.
  return (
    <p aria-hidden="true" className="chk-seen">
      {out}
      {"​"}
    </p>
  );
}

/* The drawing --------------------------------------------------------------------------------------------------------- */

const p1 = (n: number) => Math.round(n * 10) / 10;
/** Roughly, at the size the labels are set. */
const LETTER = 6.3;
const wide = (words: string) => words.length * LETTER;
/** A survey says 56° 00′. On this small a drawing, the minutes are worth their room when there are some. */
const bearing = (azimuth: number) => sayBearing(azimuth).replace(/ 00′ (?=[EW])/, " ");

/** How far a point is from the straight way between two others. */
function beside([x, y]: [number, number], [ax, ay]: [number, number], [bx, by]: [number, number]): number {
  const [dx, dy] = [bx - ax, by - ay];
  const k = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - k * dx, y - ay - k * dy);
}

function useBox() {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 640, h: 470 });
  useEffect(() => {
    const seen = new ResizeObserver(([e]) => setBox({ w: Math.round(e!.contentRect.width), h: Math.round(e!.contentRect.height) }));
    seen.observe(ref.current!);
    return () => seen.disconnect();
  }, []);
  return [ref, box] as const;
}

function Drawing({ plan, on, pick }: { plan: Plan; on: number | null; pick: (call: number) => void }) {
  const [ref, { w, h }] = useBox();
  const { sides, closes, miss, acres } = plan;
  const flat = useMemo(() => corners(sides).flat(), [sides]);
  const glide = useGlide(flat);
  const now = glide.length === flat.length ? glide : flat;
  const points = useMemo(() => Array.from({ length: now.length / 2 }, (_, i): Point => [now[i * 2]!, now[i * 2 + 1]!]), [now]);

  const small = w < 480;
  const { scale, at } = fit(points, w, h, small ? { x: 50, top: 58, bottom: 78 } : { x: 100, top: 58, bottom: 78 });
  const paper = square(scale, small ? 20 : 26);
  const step = paper * scale;
  const drawn = points.map(at);
  const [ox, oy] = drawn[0]!;
  const [ex, ey] = drawn.at(-1)!;
  const grid = [
    ...Array.from({ length: Math.ceil(w / step) + 1 }, (_, i) => `M${p1((ox % step) + i * step)} 0V${h}`),
    ...Array.from({ length: Math.ceil(h / step) + 1 }, (_, i) => `M0 ${p1((oy % step) + i * step)}H${w}`),
  ].join("");
  const out = clockwise(points) ? 1 : -1;
  const gap = !closes && sides.length > 2;

  const lines = sides.map((side, i) => {
    const [a, b] = [drawn[i]!, drawn[i + 1]!];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const full = `${bearing(side.azimuth)}  ${sayFeet(side.feet)}`;
    const words = long > wide(full) + 14 ? full : long > wide(sayFeet(side.feet)) + 10 ? sayFeet(side.feet) : null;
    // Away from the land, square to the side.
    const away = [((b[1] - a[1]) / long) * out, (-(b[0] - a[0]) / long) * out] as const;
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
    const along = [(b[0] - a[0]) / long, (b[1] - a[1]) / long] as const;
    let turn = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    if (turn > 90 || turn <= -90) turn += 180;
    return { side, a, b, full, words, away, mid, along, turn, lit: side.call !== null && side.call === on };
  });
  // Everything a label has to keep clear of: the lines, and the words along them.
  const busy = lines.flatMap(({ a, b, words, away, mid, along, lit, full }) => [
    ...[0, 0.2, 0.4, 0.6, 0.8, 1].map((k): [number, number] => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]),
    ...(words && !(lit && words !== full) ? [-0.5, -0.25, 0, 0.25, 0.5].map((k): [number, number] => [mid[0] + away[0] * 14 + along[0] * wide(words) * k, mid[1] + away[1] * 14 + along[1] * wide(words) * k]) : []),
  ]);
  if (gap) busy.push([(ox + ex) / 2, (oy + ey) / 2]);

  const beginning = small ? "Beginning" : "Point of beginning";
  const bw = wide(beginning) / 2;
  const begin = clearest([[ox - bw - 13, oy], [ox, oy + 23], [ox - bw + 6, oy + 23], [ox + bw - 6, oy + 23], [ox + bw + 13, oy], [ox, oy - 22]], { w: bw, h: 8 }, busy, { w, h });
  busy.push([begin.x, begin.y], [begin.x - bw, begin.y], [begin.x + bw, begin.y]);

  // Too small a gap to see gets a closer look, wherever there's room for it.
  const R = small ? 40 : 54;
  const across = [R + 14, w * 0.3, w / 2, w * 0.7, w - R - 14];
  const spots = [R + 14, h / 2, h - R - 14]
    .flatMap((y, row) => across.map((x, i): [number, number] => [x, row === 0 && i === 4 ? y + 58 : row === 2 && i < 2 ? y - 30 : y]))
    // Near the beginning, by a way that doesn't cross the words.
    .map((spot) => ({ spot, far: Math.hypot(spot[0] - ox, spot[1] - oy) + 220 * busy.filter((b) => Math.hypot(b[0] - ox, b[1] - oy) > 24 && beside(b, [ox, oy], spot) < 9).length }))
    .sort((a, b) => a.far - b.far)
    .map((s) => s.spot);
  const loupe = gap && miss * scale < 18 ? clearest(spots, { w: R, h: R }, busy, { w, h }) : null;
  const area = sayArea(acres);
  const n = Math.max(1, drawn.length - 1);
  const middle = [drawn.slice(0, -1).reduce((t, p) => t + p[0], 0) / n, drawn.slice(0, -1).reduce((t, p) => t + p[1], 0) / n] as const;
  const roomy = closes && clearest([middle], { w: area.length * 5.4, h: 12 }, busy, { w, h }).room > 4;

  return (
    <div ref={ref} className="chk-draw">
      <svg aria-hidden="true" viewBox={`0 0 ${w} ${h}`}>
        <path d={grid} className="chk-grid" />
        {sides.length > 1 && <path d={`M${drawn.map(([x, y]) => `${p1(x)} ${p1(y)}`).join("L")}Z`} className={clsx("chk-land", closes && "is-closed")} />}
        {roomy ? (
          <text x={p1(middle[0])} y={p1(middle[1] + 7)} textAnchor="middle" className="chk-area">
            {area}
          </text>
        ) : null}
        {lines.map(({ side, a, b, full, words, away, mid, turn, lit }, i) => {
          const d = `M${p1(a[0])} ${p1(a[1])}L${p1(b[0])} ${p1(b[1])}`;
          const half = { w: wide(full) / 2 + 10, h: 14 };
          const off = Math.abs(away[0]) * half.w + Math.abs(away[1]) * half.h + 13;
          // The line that's picked says all of itself, on a chip if there's no room along it.
          const chip =
            lit && words !== full
              ? clearest(
                  [
                    [mid[0] + away[0] * off, mid[1] + away[1] * off],
                    [Math.max(a[0], b[0]) + half.w + 14, mid[1]],
                    [Math.min(a[0], b[0]) - half.w - 14, mid[1]],
                    [mid[0], Math.max(a[1], b[1]) + 30],
                    [mid[0], Math.min(a[1], b[1]) - 30],
                    [mid[0] - away[0] * off, mid[1] - away[1] * off],
                  ],
                  half,
                  busy,
                  { w, h },
                )
              : null;
          return (
            <g key={i} className={clsx("chk-side", lit && "is-on", side.call === null && "is-guess")} onClick={side.call === null ? undefined : () => pick(side.call!)}>
              <path d={d} className="chk-hit" />
              <path d={d} className="chk-line" />
              {chip ? (
                <g transform={`translate(${p1(chip.x)} ${p1(chip.y)})`} className="chk-chip">
                  <rect x={-half.w} y={-half.h} width={half.w * 2} height={half.h * 2} rx={4} />
                  <text y={4.5} textAnchor="middle">
                    {full}
                  </text>
                </g>
              ) : words ? (
                <text transform={`translate(${p1(mid[0] + away[0] * 14)} ${p1(mid[1] + away[1] * 14)}) rotate(${p1(turn)})`} y={4.5} textAnchor="middle">
                  {words}
                </text>
              ) : null}
            </g>
          );
        })}
        {gap && !loupe && <path d={`M${p1(ex)} ${p1(ey)}L${p1(ox)} ${p1(oy)}`} className="chk-gap" />}
        {drawn.slice(1, closes ? -1 : undefined).map(([x, y], i) => (
          <circle key={i} cx={p1(x)} cy={p1(y)} r={drawn.length > 24 ? 2.4 : 4} className="chk-corner" />
        ))}
        {loupe && (
          <g className="chk-loupe">
            <path d={`M${p1(ox)} ${p1(oy)}L${p1(loupe.x)} ${p1(loupe.y)}`} />
            <circle cx={p1(loupe.x)} cy={p1(loupe.y)} r={R} />
            <Closer at={[loupe.x, loupe.y]} from={[ex, ey]} to={[ox, oy]} r={R} />
            <text x={p1(loupe.x)} y={p1(loupe.y + R * 0.62)} textAnchor="middle">
              {sayFeet(miss)} feet
            </text>
          </g>
        )}
        <circle cx={p1(ox)} cy={p1(oy)} r={6} className="chk-start" />
        {sides.length ? (
          <text x={p1(begin.x)} y={p1(begin.y + 4.5)} textAnchor="middle">
            {beginning}
          </text>
        ) : null}
        <g transform={`translate(${w - 34} 20)`} className="chk-north">
          <path d="M0 0L7 26L0 20.5Z" />
          <path d="M0 0L-7 26L0 20.5Z" />
          <text y={43} textAnchor="middle">
            N
          </text>
        </g>
        {sides.length ? (
          <text x={18} y={h - 16} className="chk-scale">
            Each square is {paper.toLocaleString("en-US")} {paper === 1 ? "foot" : "feet"}
          </text>
        ) : null}
      </svg>
    </div>
  );
}

/** The last corner and the first one, side by side. */
function Closer({ at: [x, y], from, to, r }: { at: [number, number]; from: [number, number]; to: [number, number]; r: number }) {
  const long = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  const [dx, dy] = [((to[0] - from[0]) / long) * r * 0.42, ((to[1] - from[1]) / long) * r * 0.42];
  const up = r * 0.14;
  return (
    <>
      <path d={`M${p1(x - dx)} ${p1(y - dy - up)}L${p1(x + dx)} ${p1(y + dy - up)}`} className="chk-gap" />
      <circle cx={p1(x - dx)} cy={p1(y - dy - up)} r={4} className="chk-corner" />
      <circle cx={p1(x + dx)} cy={p1(y + dy - up)} r={5.5} className="chk-start" />
    </>
  );
}

/* Both ---------------------------------------------------------------------------------------------------------------- */

export function DeedCheck() {
  const lot = useLot();
  const [own, setOwn] = useState<string | null>(null);
  const text = own ?? lot.text;
  const plan = useMemo(() => judge(text), [text]);
  const [picked, setPicked] = useState<number | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // With one line to blame, that's the one to look at.
  const blamed = plan.tries.length === 1 ? (plan.sides[plan.tries[0]!.side]?.call ?? null) : null;
  const on = picked !== null && picked < plan.reading.calls.length ? picked : blamed;
  const heard = useDeferredValue(`${plan.say} ${plan.more}`);
  // A line picked in the drawing, or one to blame, may be further down the words.
  useEffect(() => {
    const [box, mark] = [scroller.current, scroller.current?.querySelector<HTMLElement>("mark.is-on")];
    if (on === null || !box || !mark) return;
    const [seen, it] = [box.getBoundingClientRect(), mark.getBoundingClientRect()];
    if (it.top >= seen.top && it.bottom <= seen.bottom - 26) return;
    box.scrollBy({ top: it.top - seen.top - seen.height * 0.4, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [on, own]);

  const write = (next: string | null) => {
    setOwn(next);
    setPicked(null);
  };
  const show = (next: string | null) => {
    write(next);
    scroller.current?.scrollTo({ top: 0 });
  };
  const pick = (call: number) => {
    setPicked(call);
    const c = plan.reading.calls[call]!;
    // A finger on the drawing shouldn't bring up the keyboard.
    if (!matchMedia("(pointer: fine)").matches) return;
    field.current?.focus({ preventScroll: true });
    field.current?.setSelectionRange(...c.distance);
  };
  const place = () => {
    const at = field.current?.selectionStart ?? 0;
    const i = plan.reading.calls.findIndex((c) => at >= Math.min(c.bearing[0], c.distance[0]) && at <= Math.max(c.bearing[1], c.distance[1]));
    setPicked(i < 0 ? null : i);
  };
  const carry = () => {
    try {
      const kept: unknown = JSON.parse(sessionStorage.getItem(KEPT) ?? "{}");
      sessionStorage.setItem(KEPT, JSON.stringify({ ...(kept && typeof kept === "object" ? kept : {}), legal: text.trim() }));
    } catch {
      // Storage refused: the deed opens with its own example.
    }
  };

  return (
    <div className="chk">
      <div className="chk-paper">
        <div ref={scroller} className="chk-text">
          <Seen text={text} plan={plan} on={on} />
          <textarea ref={field} aria-label="Legal description" value={text} maxLength={20000} spellCheck={false} autoCorrect="off" autoCapitalize="off" placeholder="Beginning at…" onChange={(e) => write(e.target.value)} onSelect={place} />
        </div>
        <div className="chk-do">
          <button
            type="button"
            onClick={() => {
              show("");
              field.current?.focus();
            }}
          >
            Paste your own
          </button>
          <button
            type="button"
            onClick={() => {
              if (own === FARM) lot.putBack();
              show(own === FARM ? null : FARM);
            }}
          >
            {own === FARM ? "Back to 3 Orchard Lane" : "Try an old farm"}
          </button>
        </div>
      </div>
      <div className="chk-plat">
        <Drawing plan={plan} on={on} pick={pick} />
        <div className="chk-answer">
          <div>
            <p>{plan.say}</p>
            <p>{plan.more}</p>
          </div>
          <div className="chk-next">
            {plan.tries.map((t) => (
              <button
                key={`${t.side}-${t.put}`}
                type="button"
                className={siteButton("white")}
                onClick={() => write(attempt(text, t))}
                onPointerEnter={() => setPicked(plan.sides[t.side]!.call)}
                onFocus={() => setPicked(plan.sides[t.side]!.call)}
              >
                {!t.how ? "Put it in" : `${plan.tries.length > 1 ? `${nth(t.side).replace(/^./, (c) => c.toUpperCase())}, ` : "Try "}${t.put.replace(/'$/, " feet")}`}
              </button>
            ))}
            {plan.closes ? (
              <Link href={`/legal-templates/${DEED}`} onClick={carry} className={siteButton("white")}>
                Put it in a deed
              </Link>
            ) : null}
          </div>
          <p role="status" className="sr-only">
            {heard}
          </p>
        </div>
      </div>
    </div>
  );
}
