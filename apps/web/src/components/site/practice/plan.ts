import { closure, read, sayBearing, sayFeet, suspects, type Call, type Closure, type Point, type Reading } from "./survey";

/*
 * What the checker says about a legal description, and how it's drawn. The words on the page are the only thing it knows:
 * it says whether they agree with each other, never whether they're right about the ground.
 */

export interface Side {
  azimuth: number;
  feet: number;
  /** Its place in `reading.calls`, or null for a line whose numbers were worked out from the others. */
  call: number | null;
}
/** A change to try in the words, and the side it's about. */
export interface Try {
  side: number;
  from: number;
  to: number;
  put: string;
  /** The rest of "The fourth line would close it …". */
  how: string;
}
export interface Plan extends Closure {
  reading: Reading;
  sides: Side[];
  say: string;
  more: string;
  tries: Try[];
}

const NTH = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"];
export const nth = (i: number) => (NTH[i] ? `${NTH[i]} line` : `line ${i + 1}`);

/** As a deed would write it: South 56° West. */
export const deedBearing = (azimuth: number) =>
  sayBearing(azimuth)
    .replace(/^Due/, "due")
    .replace(/^N /, "North ")
    .replace(/^S /, "South ")
    .replace(/ E$/, " East")
    .replace(/ W$/, " West")
    .replace(/ 00′ (?=[EW])/, " ");

/** How fine the numbers in these words are: an old deed stops at half a degree and whole rods, a new one at seconds and hundredths. */
function grain(text: string, calls: Call[]) {
  const seconds = calls.map((c) => Math.round((c.azimuth % 90) * 3600));
  const degrees = seconds.some((s) => s % 60) ? 1 / 3600 : seconds.some((s) => s % 900) ? 1 / 60 : seconds.some((s) => s % 3600) ? 1 / 4 : 1;
  const lengths = calls.map((c) => text.slice(...c.distance));
  const places = Math.max(...lengths.map((l) => l.match(/\.(\d+)/)?.[1]!.length ?? (/[½¼¾/]/.test(l) ? 2 : 0)));
  return { degrees, places: Math.min(2, places) };
}

/** A length in the measure the line already uses. */
const deedLength = (feet: number, unit: Call["unit"], places: number) =>
  `${(feet / unit.feet).toLocaleString("en-US", { minimumFractionDigits: unit.feet === 1 ? places : 0, maximumFractionDigits: places })}${unit.word === "'" ? "" : " "}${unit.word}`;

const SQUARE_FEET = 43560;
/** Small lots are sold by the square foot. */
export const sayArea = (acres: number) => (acres < 0.5 ? `${Math.round(acres * SQUARE_FEET).toLocaleString("en-US")} square feet` : `${acres.toFixed(2)} acres`);

const count = (n: number) => (["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"][n] ?? String(n));

export function judge(text: string): Plan {
  // A second "beginning at" starts another piece of land, or one that's kept back.
  const starts = [...text.matchAll(/\bbeginning\s+(?:at|on|in)\b/gi)].map((m) => m.index);
  const reading = read(starts.length > 1 ? text.slice(0, starts[1]) : text);
  const { calls, unread, openEnd } = reading;
  const known: Side[] = calls.map((c, call) => ({ azimuth: c.azimuth, feet: c.feet, call }));
  const alone = closure(known);

  // One line without numbers has to be whatever the others leave open.
  const oneLeft = !alone.closes && calls.length > 1 && unread.length === (openEnd ? 0 : 1);
  const place = openEnd || !unread[0] ? calls.length : calls.filter((c) => c.bearing[0] < unread[0]![0]).length;
  const sides: Side[] = oneLeft ? [...known.slice(0, place), { ...alone.home, call: null }, ...known.slice(place)] : known;
  const walked = oneLeft ? closure(sides) : alone;

  const told = (say: string, more: string, tries: Try[] = []): Plan => ({
    ...walked,
    reading,
    sides,
    say,
    more: starts.length > 1 ? `${more} There are ${starts.length} pieces of land in these words, and this is the first.` : more,
    tries,
  });
  const fine = calls.length ? grain(text, calls) : { degrees: 1, places: 0 };
  // As round as the words around it, if that still closes.
  const round = (side: number, to: Partial<Side>, by: Partial<Side>) => (closure(sides.map((s, i) => (i === side ? { ...s, ...by } : s))).closes ? { ...to, ...by } : to);
  const near = (azimuth: number) => Math.round(azimuth / fine.degrees) * fine.degrees;
  const way = oneLeft ? { azimuth: alone.home.azimuth, ...round(place, {}, { azimuth: near(alone.home.azimuth) }) }.azimuth : alone.home.azimuth;
  const missing = `${deedBearing(way)}, for ${sayFeet(alone.home.feet)} feet`;

  if (!text.trim()) return told("Paste a legal description.", "Take it from “Beginning at” to the end of the last line.");
  if (!calls.length) {
    if (/\b(?:lots?|units?)\s+(?:no\.?\s*)?[\dA-Z]/i.test(text) && /\b(?:block|plat|plan|map|subdivision|addition)\b/i.test(text))
      return told("There are no lines here to walk.", "These words name a lot on a recorded map. Its lines are on the map.");
    if (/\bsection\s+\d/i.test(text) && /(?:quarter|half|[12]\/[24]|[¼½])/i.test(text))
      return told("There are no lines here to walk.", "These words take a section by halves and quarters, so there’s no path around it.");
    return told("There are no lines here yet.", "Each one needs a bearing and a length in figures, like North 14° 20′ East, 236 feet.");
  }
  if (calls.length < 3 && !oneLeft) return told(calls.length === 1 ? "One line so far." : "Two lines so far.", "It takes at least three to come back to the beginning.");
  if (oneLeft) {
    if (!openEnd) return told("One line has no numbers.", `It’s underlined. If the others are right, it runs ${missing}.`);
    const [at] = [...text.matchAll(/\bthence\b/gi)].slice(-1).map((m) => m.index + m[0].length);
    const put = ` ${deedBearing(way)}, ${sayFeet(alone.home.feet)} feet,`;
    return told("The last line has no numbers.", `To come home, it runs ${missing}.`, at === undefined ? [] : [{ side: place, from: at, to: at, put, how: "" }]);
  }
  if (alone.closes) {
    const area = sayArea(alone.acres);
    const said = Number(text.match(/\b(\d[\d,]*(?:\.\d+)?)\s*(?:±\s*)?acres?\b/i)?.[1]!.replaceAll(",", ""));
    const off = said > 0 && Math.abs(said - alone.acres) > Math.max(0.01, alone.acres * 0.03);
    const undrawn = unread.length ? ` ${count(unread.length)} ${unread.length === 1 ? "line has" : "lines have"} no numbers and ${unread.length === 1 ? "isn’t" : "aren’t"} drawn.` : "";
    return told(
      alone.miss < 0.01 ? "It closes." : `It closes to within ${sayFeet(alone.miss)} feet.`,
      `It’s ${sayFeet(alone.around)} feet around, with ${area} inside${off ? `. The words say ${said} acres` : ""}.${undrawn}`,
    );
  }
  if (unread.length || openEnd) {
    const n = unread.length + (openEnd ? 1 : 0);
    return told(`${count(n)} lines have no numbers.`, "They’re underlined. Without them, this isn’t the whole boundary.");
  }

  const tries = suspects(calls).map(({ line, feet, azimuth }): Try => {
    const c = calls[line]!;
    if (feet === undefined) {
      const put = deedBearing(round(line, { azimuth }, { azimuth: near(azimuth!) }).azimuth!);
      return { side: line, from: c.bearing[0], to: c.bearing[1], put, how: `if it ran ${put}` };
    }
    const rounded = Number((feet / c.unit.feet).toFixed(fine.places)) * c.unit.feet;
    const put = deedLength(round(line, { feet }, { feet: rounded }).feet!, c.unit, closure(sides.map((s, i) => (i === line ? { ...s, feet: rounded } : s))).closes ? fine.places : 2);
    return { side: line, from: c.distance[0], to: c.distance[1], put, how: `at ${put.replace(/'$/, " feet")}` };
  });
  const say = `It misses by ${sayFeet(alone.miss)} feet.`;
  if (tries.length === 1) return told(say, `The ${nth(tries[0]!.side)} would close it ${tries[0]!.how}.`, tries);
  // A wrong length is likelier than a wrong direction.
  if (tries.length) return told(say, "Any one of these would close it.", tries.sort((a, b) => Number(/[NS]/.test(a.put[0]!)) - Number(/[NS]/.test(b.put[0]!))).slice(0, 3));
  if (alone.miss > alone.around / 5) return told(say, `If a line is missing at the end, it runs ${missing}.`);
  return told(say, "No single line explains it. Compare each one with the deed before this.");
}

export const attempt = (text: string, t: Try) => text.slice(0, t.from) + t.put + text.slice(t.to);

/* Drawing ------------------------------------------------------------------------------------------------------------- */

export interface Fit {
  /** Pixels to a foot. */
  scale: number;
  at: (p: Point) => [number, number];
}
/** The largest the walk can be drawn in a box with this much room kept around it. */
export function fit(points: readonly Point[], w: number, h: number, room: { x: number; top: number; bottom: number }): Fit {
  const [es, ns] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const [e0, e1, n0, n1] = [Math.min(...es), Math.max(...es), Math.min(...ns), Math.max(...ns)];
  const scale = Math.min(Math.max(40, w - 2 * room.x) / Math.max(1, e1 - e0), Math.max(40, h - room.top - room.bottom) / Math.max(1, n1 - n0), 40);
  const [cx, cy] = [w / 2, (room.top + h - room.bottom) / 2];
  return { scale, at: (p) => [cx + (p[0] - (e0 + e1) / 2) * scale, cy - (p[1] - (n0 + n1) / 2) * scale] };
}
/** Round feet to a square of the paper, at least `least` pixels wide. */
export function square(scale: number, least: number): number {
  for (let ten = 0.1; ; ten *= 10) for (const n of [1, 2, 5]) if (n * ten * scale >= least) return Math.round(n * ten * 10) / 10;
}
/** The first of a few places for a label that keeps clear of what's drawn, or else the clearest of them. */
export function clearest(places: readonly (readonly [number, number])[], half: { w: number; h: number }, others: readonly (readonly [number, number])[], box: { w: number; h: number }) {
  const kept = (n: number, by: number, to: number) => Math.min(to - by - 10, Math.max(by + 10, n));
  const all = places.map(([x0, y0]) => {
    const [x, y] = [kept(x0, half.w, box.w), kept(y0, half.h, box.h)];
    return { x, y, room: Math.min(...others.map(([ox, oy]) => Math.max(Math.abs(ox - x) - half.w, Math.abs(oy - y) - half.h))) };
  });
  return all.find((p) => p.room >= 9) ?? all.reduce((a, b) => (b.room > a.room ? b : a));
}
/** Whether the walk goes round clockwise, so its outside is on the left. */
export function clockwise(points: readonly Point[]): boolean {
  let twice = 0;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length]!;
    twice += a[0] * b[1] - b[0] * a[1];
  });
  return twice <= 0;
}
