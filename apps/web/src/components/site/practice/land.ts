import type { Point } from "./survey";

/*
 * Land seen from the air. Points are feet east and north of the lot's first corner; `see` puts them on the picture, and
 * `lay` gives the transform that lays words flat on the ground.
 */

export interface Camera {
  /** Where the middle of the lot stands in the picture, and how many units a foot is there. */
  x: number;
  y: number;
  scale: number;
  /** Degrees the ground leans away, and degrees the land is turned. */
  tilt: number;
  turn: number;
  /** Feet from the eye to the middle of the lot: smaller is steeper. */
  far: number;
  middle: Point;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const rad = (deg: number) => (deg * Math.PI) / 180;

export type See = (east: number, north: number, up?: number) => [number, number];

export function see(c: Camera): See {
  const [ct, st] = [Math.cos(rad(c.tilt)), Math.sin(rad(c.tilt))];
  const [ca, sa] = [Math.cos(rad(c.turn)), Math.sin(rad(c.turn))];
  return (east, north, up = 0) => {
    const [e, n] = [east - c.middle[0], north - c.middle[1]];
    const [u, v] = [e * ca - n * sa, e * sa + n * ca];
    const near = 1 + (v * st - up * ct) / c.far;
    return [c.x + (c.scale * u) / near, c.y - (c.scale * (v * ct + up * st)) / near];
  };
}

/** Words on the ground, running toward `azimuth`. One unit of the text is one foot. */
export function lay(at: See, east: number, north: number, azimuth: number): string {
  const [e, n] = [Math.sin(rad(azimuth)), Math.cos(rad(azimuth))];
  const o = at(east, north);
  const along = at(east + e, north + n);
  const over = at(east - n, north + e);
  const r = (x: number) => Math.round(x * 1000) / 1000;
  return `matrix(${r(along[0] - o[0])} ${r(along[1] - o[1])} ${r(o[0] - over[0])} ${r(o[1] - over[1])} ${r1(o[0])} ${r1(o[1])})`;
}

/** Whether words toward `azimuth` would be read from left to right in the picture. */
export const forward = (at: See, east: number, north: number, azimuth: number) => at(east + Math.sin(rad(azimuth)), north + Math.cos(rad(azimuth)))[0] >= at(east, north)[0];

export const path = (points: [number, number][], close = false) => `M${points.map((p) => `${r1(p[0])} ${r1(p[1])}`).join("L")}${close ? "Z" : ""}`;

/* The neighbourhood around the sample lot ------------------------------------------------------------------------------ */

const away = (p: Point, azimuth: number, feet: number): Point => [p[0] + feet * Math.sin(rad(azimuth)), p[1] + feet * Math.cos(rad(azimuth))];

/** The lot's lines: Orchard Lane runs east along `LANE`, the neighbours' lines go north along `WEST` and `EAST`. */
const LANE = 96 + 1 / 3;
const WEST = 14 + 1 / 3;
const EAST = 9.75;
const corner: Point = [0, 0];
const street: Point = [219.55, -24.35];

const lines: [Point, Point][] = [];
const line = (a: Point, b: Point) => lines.push([a, b]);
const lane = (k: number) => away(corner, LANE, k);
const south = (k: number) => away(lane(k), LANE + 90, 50);
const over = away(street, LANE, 46);

// Orchard Lane, and Brook Street across it.
line(lane(-1500), corner);
line(over, away(over, LANE, 1500));
line(south(-1500), south(221));
line(south(267), south(1700));
line(street, away(street, EAST, 1500));
line(over, away(over, EAST, 1500));
line(south(221), away(south(221), EAST + 180, 700));
line(south(267), away(south(267), EAST + 180, 700));
// Next door, to the west: lines north from the lane, and the back line they stop at.
for (const k of [-128, -262, -388, -520, -655, -790, -930]) line(lane(k), away(lane(k), WEST, 236));
line(away(corner, WEST, 236), away(lane(-1500), WEST, 236));
// Behind, up to the next road.
for (const k of [-60, -196, -330, -470, -610]) line(away(lane(k), WEST, 236), away(lane(k), WEST, 470));
line(away(lane(-1500), WEST, 470), away(lane(226), EAST, 470));
line(away(lane(-1500), WEST, 520), away(lane(226), EAST, 520));
line(away(corner, WEST, 236), away(corner, WEST, 470));
for (const k of [-420, -260, -90, 80]) line(away(lane(k), WEST, 520), away(lane(k), WEST, 900));
// Across Brook Street.
for (const k of [128, 250, 386, 512, 650, 790]) line(away(over, LANE, k), away(away(over, LANE, k), EAST, 214));
line(away(over, EAST, 214), away(away(over, LANE, 1500), EAST, 214));
for (const n of [330, 452, 580]) line(away(over, EAST, n), away(away(over, LANE, 260), EAST, n));
line(away(away(over, LANE, 260), EAST, 214), away(away(over, LANE, 260), EAST, 900));
// Across the lane.
for (const k of [-640, -505, -372, -240, -112, 24, 122]) line(south(k), away(south(k), LANE + 90, 190));
line(away(south(-1500), LANE + 90, 190), away(south(200), LANE + 90, 190));
for (const k of [380, 505, 640]) line(south(k), away(south(k), LANE + 90, 210));
line(away(south(260), LANE + 90, 210), away(south(1500), LANE + 90, 210));

export const NEIGHBOURS: readonly [Point, Point][] = lines;

export const NAMES: { words: string; at: Point; toward: number; size: number }[] = [
  { words: "Orchard Lane", at: away(south(-330), LANE - 90, 17), toward: LANE, size: 25 },
  { words: "Orchard Lane", at: away(south(420), LANE - 90, 17), toward: LANE, size: 25 },
  { words: "Brook Street", at: away(away(street, EAST, 292), LANE, 15), toward: EAST, size: 24 },
  { words: "Holm", at: away(lane(-80), WEST, 96), toward: LANE, size: 21 },
  { words: "1", at: away(lane(-206), WEST, 104), toward: LANE, size: 24 },
  { words: "4", at: away(away(over, LANE, 52), EAST, 96), toward: LANE, size: 24 },
  { words: "5", at: away(away(over, LANE, 178), EAST, 96), toward: LANE, size: 24 },
  { words: "6", at: away(away(over, LANE, 308), EAST, 96), toward: LANE, size: 24 },
  { words: "12", at: away(south(-60), LANE + 90, 108), toward: LANE, size: 24 },
  { words: "13", at: away(south(62), LANE + 90, 108), toward: LANE, size: 24 },
  { words: "14", at: away(south(158), LANE + 90, 108), toward: LANE, size: 24 },
];
