/*
 * The Messages hero: a paper cup for you, one for each colleague, and a string from the knot in the middle to whoever is
 * on the line. This is the drawing with the clock stopped, in its own units (640 by 740), and the words beside it.
 */

export const COLLEAGUES = ["dana", "priya", "lee", "theo"] as const;
export type Colleague = (typeof COLLEAGUES)[number];
export const NAMES: Record<Colleague, string> = { dana: "Dana", priya: "Priya", lee: "Lee", theo: "Theo" };

export interface Line {
  id: string;
  name: string;
  on: readonly Colleague[];
  /** What goes down the line when the field is empty, one after another. */
  says: readonly string[];
}

export const LINES: readonly Line[] = [
  { id: "ellis", name: "Ellis v. Harbor Point", on: ["dana", "priya", "lee"], says: ["The receipt came in", "They want to settle", "Who has the June ledger?"] },
  { id: "chen", name: "Chen custody", on: ["priya", "theo"], says: ["Maya signed it", "Hearing moved to the 14th", "Can you call the school?"] },
  { id: "firm", name: "Everyone at the firm", on: COLLEAGUES, says: ["We close at noon Friday", "Lunch is here", "Sam is back Monday"] },
];

/** The longest message that still reads in a bubble. */
export const LONGEST_WORDS = 44;

type Point = readonly [number, number];
interface Cup {
  /** The middle of the cup's bottom, where its string goes in. */
  at: Point;
  size: number;
  /** Degrees it tips to when nobody has hold of its string. */
  rest: number;
}

export const VIEW = [640, 740] as const;
export const KNOT: Point = [292, 388];
const YOU: Cup = { at: [138, 556], size: 1.02, rest: 0 };
const CUPS: Record<Colleague, Cup> = {
  dana: { at: [420, 216], size: 0.62, rest: -10 },
  priya: { at: [478, 356], size: 0.7, rest: 42 },
  lee: { at: [446, 498], size: 0.8, rest: 38 },
  theo: { at: [346, 600], size: 0.66, rest: 40 },
};

export interface Pose {
  /** Where the cup stands and how it's turned, for its own `transform`. */
  cup: string;
  /** Past a quarter turn the cup is drawn mirrored, so the light still comes from above. */
  over: boolean;
  /** The string, from the knot (or its loose end) to the cup; yours from the cup to the knot. */
  string: string;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const n = (v: number) => Math.round(v * 10) / 10;
const place = ([x, y]: Point, angle: number, size: number) => `translate(${n(x)} ${n(y)}) rotate(${n((angle * 180) / Math.PI)}) scale(${size})`;

/**
 * A cup and its string. `hold` is 1 with the string tight and 0 with it hanging; a spring may take it a little past
 * either. `bend` is how far a plucked string stands off its straight line just now.
 */
export function pose(who: Colleague | "you", hold = 1, bend = 0): Pose {
  const { at, size, rest } = who === "you" ? YOU : CUPS[who];
  const tight = Math.atan2(at[1] - KNOT[1], at[0] - KNOT[0]);
  const angle = mix((rest * Math.PI) / 180, tight, hold);
  const [x, y] = [at[0], at[1] + (1 - hold) * 12];
  const [ax, ay] = [Math.cos(angle), Math.sin(angle)];
  // Tight: nearly straight, with the little sag any string has. Loose: out of the bottom of the cup, then down.
  const along = (t: number): Point => [mix(x, KNOT[0], t) - Math.sin(tight) * bend, mix(y, KNOT[1], t) + 5 + Math.cos(tight) * bend];
  const loose: Point[] = [
    [x - ax * 36, y - ay * 36],
    [x - ax * 48 - 12, y - ay * 48 + 52],
    [x - ax * 34 + 6, y - ay * 34 + 104],
  ];
  const stretched: Point[] = [along(0.33), along(0.66), KNOT];
  const [near, far, end] = loose.map((p, i) => [mix(p[0], stretched[i]![0], hold), mix(p[1], stretched[i]![1], i === 2 ? Math.min(1, hold) : hold)] as const) as [Point, Point, Point];
  const free: Point = [mix(loose[2]![0], KNOT[0], Math.min(1, hold)), end[1]];
  const xy = (p: Point) => `${n(p[0])} ${n(p[1])}`;
  const string = who === "you" ? `M${xy([x, y])}C${xy(near)} ${xy(far)} ${xy(free)}` : `M${xy(free)}C${xy(far)} ${xy(near)} ${xy([x, y])}`;
  return { cup: place([x, y], angle, size), over: ax < 0, string };
}

/** Where the label is wrapped round your string: its place along it, and the string's slope there. */
export function label(bend = 0): { at: Point; slope: number } {
  const [dx, dy] = [KNOT[0] - YOU.at[0], KNOT[1] - YOU.at[1]];
  const slope = Math.atan2(dy, dx);
  return { at: [n(YOU.at[0] + dx * 0.53 + Math.sin(slope) * bend * 0.75), n(YOU.at[1] + dy * 0.53 + 3.6 - Math.cos(slope) * bend * 0.75)], slope: n((slope * 180) / Math.PI) };
}

const list = (who: readonly Colleague[]) => {
  const names = who.map((w) => NAMES[w]);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
};
export const offLine = (line: Line) => COLLEAGUES.filter((w) => !line.on.includes(w));

/** Who is on a line, and who can't tell there is one. */
export function whoIsOn(line: Line): string {
  const off = offLine(line);
  if (off.length === 0) return "Everyone at your firm is on this line from the day they join.";
  return `${list(line.on)} are on this line. ${list(off)} ${off.length > 1 ? "aren’t" : "isn’t"}, and can’t tell there is one.`;
}

/** The same, once a message has come out at the other end. */
export function whoHasIt(line: Line): string {
  const off = offLine(line);
  if (off.length === 0) return "Everyone at your firm has it.";
  return `${list(line.on)} have it. ${list(off)} ${off.length > 1 ? "don’t" : "doesn’t"} know there’s a line.`;
}
