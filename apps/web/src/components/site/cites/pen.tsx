/*
 * The clerk's blue pen: a ring round a page number or a word, a tick, a cross, a query, a line under. Each is drawn in the
 * direction a hand would, so it can be animated by its dash (`.pen-stroke` in cites.css).
 */
const STROKES = {
  loop: { box: "0 0 150 52", d: "M106 6C76-1 24 3 8 17-6 33 26 48 78 48c48 0 73-12 67-28C139 5 96 1 58 7" },
  ring: { box: "0 0 74 40", d: "M52 5C36 0 12 3 5 15c-6 11 8 20 27 21 20 1 37-6 37-17C69 8 47 2 27 5" },
  tick: { box: "0 0 34 34", d: "M4 19c4 2 7 6 9 11C16 19 22 9 31 3" },
  cross: { box: "0 0 34 34", d: "M6 5c7 7 14 15 23 25M28 4C20 12 12 21 5 30" },
  query: { box: "0 0 34 34", d: "M10 10c1-6 6-8 10-7 6 1 8 7 4 11-4 4-7 5-7 10M17 30v1" },
  nearly: { box: "0 0 34 34", d: "M4 20c4-8 9-9 13-4 4 5 9 5 13-4" },
  under: { box: "0 0 200 12", d: "M3 7c30-4 62-4 96-2 34 1 66 0 98-3" },
} as const;
export type Stroke = keyof typeof STROKES;

export function Pen({ stroke, className }: { stroke: Stroke; className?: string }) {
  const { box, d } = STROKES[stroke];
  return (
    <svg aria-hidden="true" viewBox={box} className={className} fill="none">
      <path className="pen-stroke" d={d} pathLength={1} stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
