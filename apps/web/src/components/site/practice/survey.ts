/*
 * Reads a legal description by metes and bounds, walks its lines, and says whether the last one comes back to where the
 * first began. Everything happens in the browser. Distances are feet; east and north are positive.
 */

export interface Call {
  /** Degrees from north, clockwise. */
  azimuth: number;
  feet: number;
  /** The measure it's written in, as written, and how many feet that is. */
  unit: { word: string; feet: number };
  /** Where the bearing and the distance stand in the text. */
  bearing: [number, number];
  distance: [number, number];
}
export interface Reading {
  /** Lines from the first corner to the point of beginning, if the description starts somewhere else. */
  ties: Call[];
  calls: Call[];
  /** Lines that couldn't be read: no bearing, or no distance. */
  unread: [number, number][];
  /** The last words lead back to the beginning without saying how. */
  openEnd: boolean;
}
export type Point = readonly [east: number, north: number];

/* Reading ------------------------------------------------------------------------------------------------------------- */

/** The same text, letter for letter, with one kind of mark for degrees, minutes and seconds. */
const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’‘′´`]/g, "'")
    .replace(/[”“″]/g, '"')
    .replace(/[º˚]/g, "°")
    .replace(/[–—]/g, "-");

const MIN = String.raw`(?:'(?!')|minutes?|mins?\.?|m\b)`;
const SEC = String.raw`(?:"|''|seconds?|secs?\.?)`;
/** Old compass bearings stop at a half or a quarter of a degree. */
const PART = String.raw`(?:\s*([½¼¾])|\s+(\d)\/(\d))?`;
const QUADRANT = new RegExp(
  String.raw`\b(north|south|n|s)\.?\s*(\d{1,2}(?:\.\d+)?)${PART}\s*(?:°|degrees?|degs?\.?|d\b|-|(?=\s*\d|\s*[ew]))?\s*(?:(\d{1,2}(?:\.\d+)?)\s*(?:${MIN}|-|(?=\s*\d|\s*[ew]))\s*(?:(\d{1,2}(?:\.\d+)?)\s*${SEC}?\s*)?)?[\s,]*(east|west|e|w)\b\.?`,
  "g",
);
const CARDINAL = /\b(?:due\s+)?(north|south|east|west)(?:erly)?\b(?=[\s,]*(?:a\s+distance\s+of\s+|for\s+)?\d)/g;

const FEET: [RegExp, number][] = [
  [/^(?:feet|foot|ft\b\.?|'(?!'))/, 1],
  [/^(?:rods?|poles?|perch(?:es)?|rds?\b\.?)\b/, 16.5],
  [/^(?:chains?|chs?\b\.?)/, 66],
  [/^(?:links?|lks?\b\.?)/, 0.66],
  // One third of a Texas vara is a foot less a ninth: 33 1/3 inches (Tex. Nat. Res. Code 21.077).
  [/^(?:varas?|vrs?\b\.?)/, 100 / 36],
  [/^(?:yards?|yds?\b\.?)/, 3],
  [/^(?:met(?:er|re)s?\b)/, 1 / 0.3048],
  [/^(?:inches|inch|in\b\.|")/, 1 / 12],
];
const PARTS: Record<string, number> = { "½": 0.5, "¼": 0.25, "¾": 0.75 };
const part = (mark?: string, over?: string, under?: string) => (mark ? PARTS[mark]! : over ? Number(over) / Number(under) : 0);
const NUMBER = /(\d[\d,]*(?:\.\d+)?)(?:\s*([½¼¾])|\s+(\d)\/(\d))?\s*\)?\s*/g;

/** The first distance at or after `from`, with a smaller unit after it if there is one (3 chains 25 links). */
function distanceFrom(t: string, from: number, to: number): Pick<Call, "feet" | "unit" | "distance"> | null {
  let feet = 0;
  let first: Call["unit"] | null = null;
  let at: [number, number] | null = null;
  let last = Infinity;
  NUMBER.lastIndex = from;
  for (let m = NUMBER.exec(t); m && m.index < to; m = NUMBER.exec(t)) {
    const rest = t.slice(NUMBER.lastIndex);
    const unit = FEET.map(([r, f]) => ({ word: rest.match(r)?.[0] ?? "", f })).find((u) => u.word);
    if (at && (!unit || m.index - at[1] > 6 || unit.f >= last)) break;
    if (!unit) continue;
    const n = Number(m[1]!.replaceAll(",", "")) + part(m[2], m[3], m[4]);
    const end: number = NUMBER.lastIndex + unit.word.length;
    feet += n * unit.f;
    at = [at ? at[0] : m.index, end];
    last = unit.f;
    first ??= { word: unit.word, feet: unit.f };
    NUMBER.lastIndex = end;
  }
  return at && first && { feet, unit: first, distance: at };
}

export function read(text: string): Reading {
  const t = plain(text);
  const found: { azimuth: number; at: [number, number] }[] = [];
  for (const m of t.matchAll(QUADRANT)) {
    const angle = Number(m[2]) + part(m[3], m[4], m[5]) + Number(m[6] ?? 0) / 60 + Number(m[7] ?? 0) / 3600;
    if (angle > 90) continue;
    const south = m[1]![0] === "s";
    const west = m[8]![0] === "w";
    found.push({ azimuth: south ? (west ? 180 + angle : 180 - angle) : west ? (360 - angle) % 360 : angle, at: [m.index, m.index + m[0].length] });
  }
  for (const m of t.matchAll(CARDINAL)) {
    if (found.some((f) => m.index < f.at[1] && m.index + m[0].length > f.at[0])) continue;
    found.push({ azimuth: { n: 0, e: 90, s: 180, w: 270 }[m[1]![0]!]!, at: [m.index, m.index + m[0].length] });
  }
  found.sort((a, b) => a.at[0] - b.at[0]);

  const calls: Call[] = [];
  const unread: [number, number][] = [];
  let past = 0;
  found.forEach((f, i) => {
    const next = found[i + 1]?.at[0] ?? t.length;
    // A curve is drawn as its chord. The chord's length can come before its bearing.
    const before = t.slice(past, f.at[0]).match(/\bchord\b(?![\s\S]*;)/);
    const after = t.slice(f.at[1], next).match(/\bchord\s+(?:distance|length)\b/);
    const d =
      (before && distanceFrom(t, past + before.index!, f.at[0])) ||
      (after && distanceFrom(t, f.at[1] + after.index!, next)) ||
      distanceFrom(t, f.at[1], next);
    if (!d) unread.push(f.at);
    else {
      calls.push({ azimuth: f.azimuth, bearing: f.at, ...d });
      past = Math.max(f.at[1], d.distance[1]);
    }
  });

  // A line that follows a creek or a wall has no numbers to draw.
  const thence = [...t.matchAll(/\bthence\b/g)].map((m) => m.index);
  thence.forEach((from, i) => {
    const to = thence[i + 1] ?? t.length;
    if (found.some((f) => f.at[0] >= from && f.at[0] < to) || /(?:point|place)\s+of\s+beginning/.test(t.slice(from, to))) return;
    const words = text.slice(from, to).match(/^[^;.]{0,140}(?=[\s;.]|$)/)?.[0].trimEnd();
    unread.push([from, from + (words?.length || 6)]);
  });
  unread.sort((a, b) => a[0] - b[0]);

  // "Commencing at a corner; thence …; to the point of beginning; thence …": the first lines only lead there.
  const home = /\b(?:point|place)\s+of\s+beginning\b|\bp\.?\s?o\.?\s?b\b/g;
  const start = t.search(/\bcommenc/);
  const first = start < 0 ? -1 : (home.exec(t)?.index ?? -1);
  const ties = first < 0 ? [] : calls.filter((c) => c.bearing[0] < first);
  const own = calls.slice(ties.length);
  // With nothing after it, that was the end of the walk and not the start.
  const [leads, walk] = own.length ? [ties, own] : [[], calls];
  const lastWord = Math.max(...[...walk, { distance: [0, 0] as const }].map((c) => c.distance[1]));
  const openEnd = walk.length > 1 && /\bthence\b[^;]*(?:point|place)\s+of\s+beginning/.test(t.slice(lastWord));
  return { ties: leads, calls: walk, unread, openEnd };
}

/* Walking ------------------------------------------------------------------------------------------------------------- */

const step = (c: Pick<Call, "azimuth" | "feet">): Point => [c.feet * Math.sin((c.azimuth * Math.PI) / 180), c.feet * Math.cos((c.azimuth * Math.PI) / 180)];

/** Every corner, from the beginning at 0, 0 to wherever the last line ends. */
export function corners(calls: Pick<Call, "azimuth" | "feet">[]): Point[] {
  const out: Point[] = [[0, 0]];
  for (const c of calls) {
    const [e, n] = step(c);
    const [pe, pn] = out.at(-1)!;
    out.push([pe + e, pn + n]);
  }
  return out;
}

export interface Closure {
  /** How far the last line ends from the beginning. */
  miss: number;
  around: number;
  acres: number;
  closes: boolean;
  /** The line that would finish the walk. */
  home: { azimuth: number; feet: number };
}
const azimuthOf = (e: number, n: number) => ((Math.atan2(e, n) * 180) / Math.PI + 360) % 360;

export function closure(calls: Pick<Call, "azimuth" | "feet">[]): Closure {
  const at = corners(calls);
  const [e, n] = at.at(-1)!;
  const around = calls.reduce((sum, c) => sum + c.feet, 0);
  const miss = Math.hypot(e, n);
  let twice = 0;
  for (let i = 0; i < at.length; i++) {
    const a = at[i]!;
    const b = at[(i + 1) % at.length]!;
    twice += a[0] * b[1] - b[0] * a[1];
  }
  // Bearings to the second and lengths to the hundredth never come back exactly.
  return { miss, around, acres: Math.abs(twice) / 2 / 43560, closes: calls.length > 2 && miss <= Math.max(0.1, around / 5000), home: { azimuth: azimuthOf(-e, -n), feet: miss } };
}

export interface Suspect {
  line: number;
  /** What this one line would have to say for the rest to close. */
  feet?: number;
  azimuth?: number;
}

/** Lines that explain the gap by themselves: one wrong length, or one wrong direction. */
export function suspects(calls: Pick<Call, "azimuth" | "feet">[]): Suspect[] {
  const { closes, miss, around } = closure(calls);
  if (closes || calls.length < 3) return [];
  const [se, sn] = corners(calls).at(-1)!;
  const near = Math.max(0.1, around / 5000);
  return calls.flatMap((c, line): Suspect[] => {
    const [e, n] = step(c);
    // What the line would have to be.
    const [we, wn] = [e - se, n - sn];
    const feet = Math.hypot(we, wn);
    const across = Math.abs(we * n - wn * e) / c.feet;
    const along = we * e + wn * n > 0;
    if (along && across <= near && feet > 1) return [{ line, feet }];
    if (Math.abs(feet - c.feet) <= near && miss > near) return [{ line, azimuth: azimuthOf(we, wn) }];
    return [];
  });
}

/* Saying -------------------------------------------------------------------------------------------------------------- */

const two = (n: number) => String(n).padStart(2, "0");
/** N 14° 20′ E, with seconds only when there are some. */
export function sayBearing(azimuth: number): string {
  const a = ((azimuth % 360) + 360) % 360;
  const south = a > 90 && a < 270;
  const west = a > 180;
  const off = a <= 90 ? a : a <= 180 ? 180 - a : a <= 270 ? a - 180 : 360 - a;
  const all = Math.round(off * 3600);
  const [d, m, s] = [Math.floor(all / 3600), Math.floor((all % 3600) / 60), all % 60];
  if (all === 0) return south ? "Due south" : "Due north";
  if (all === 324000) return west ? "Due west" : "Due east";
  return `${south ? "S" : "N"} ${d}° ${two(m)}′${s ? ` ${two(s)}″` : ""} ${west ? "W" : "E"}`;
}
export const sayFeet = (feet: number) => feet.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
