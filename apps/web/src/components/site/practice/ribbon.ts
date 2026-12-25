/*
 * The litigation hero's ribbon: one calendar page a day, blown through the sky in a long S. It's worked out in space (a
 * path, a camera a little above it, a light at the upper left) and handed to CSS as one flat transform per page, so the
 * server draws it and it stays sharp at any width. Lengths are shares of the stage's width.
 */

type V = [number, number, number];
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V): V => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** Turns `a` about the unit axis `k`. */
const turn = (a: V, k: V, r: number): V => {
  const [c, s] = [Math.cos(r), Math.sin(r)];
  return add(add([a[0] * c, a[1] * c, a[2] * c], cross(k, a), s), k, dot(k, a) * (1 - c));
};
/** The same small unevenness every time for the same page. */
const uneven = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
};

export interface Shape {
  /** How far the path swings to each side, how deep it goes and how much it climbs. */
  swing: number;
  deep: number;
  climb: number;
  wave: number;
  start: number;
  /** The camera: how far off, how far above (radians), and where the path sits on the stage. */
  far: number;
  above: number;
  at: [number, number];
  /** One page's width in space. */
  page: number;
  /** From which part of the path on the pages come loose, and how far they fly. */
  loose: number;
  fly: number;
}

export const WIDE: Shape = { swing: 0.4, deep: 1, climb: 0.3, wave: 0.05, start: 0.35, far: 1.75, above: 0.4, at: [0.52, 0.52], page: 0.05, loose: 0.9, fly: 0.16 };
export const TALL: Shape = { swing: 0.42, deep: 1.35, climb: 0.5, wave: 0.03, start: 0.3, far: 4.4, above: 0.52, at: [0.535, 0.76], page: 0.052, loose: 0.93, fly: 0.05 };

export interface Sheet {
  /** Where its middle is, in hundredths of the stage's width. */
  x: number;
  y: number;
  /** The flat transform that turns a square page into this one. */
  m: [number, number, number, number];
  /** Its width in hundredths of the stage's width, before turning. */
  size: number;
  /** 0 in shade, 1 in full light. */
  light: number;
  depth: number;
  /** We're looking at the back of it. */
  back: boolean;
}

const TURNS = 3 * Math.PI;
const LIGHT = unit([-0.45, 0.75, 0.6]);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function ribbon(n: number, s: Shape): Sheet[] {
  // It starts nearer the middle than it swings, so its first page has room beside the words.
  const path = (a: number): V => [-s.swing * Math.cos(a) * (1 - s.start * Math.exp(-a * a)), s.climb * (a / TURNS) + s.wave * Math.sin(a * 1.35 + 0.7), s.deep * (0.5 - a / TURNS)];
  // Even steps along the path, not along its angle.
  const STEPS = 900;
  const along = [0];
  for (let i = 1; i <= STEPS; i++) along.push(along[i - 1]! + Math.hypot(...add(path((i / STEPS) * TURNS), path(((i - 1) / STEPS) * TURNS), -1)));
  const angleAt = (part: number) => {
    const want = part * along[STEPS]!;
    const i = along.findIndex((d) => d >= want);
    return ((i < 0 ? STEPS : i) / STEPS) * TURNS;
  };
  const camera = (p: V): [number, number, number] => {
    const [c, e] = [Math.cos(s.above), Math.sin(s.above)];
    const toward = p[1] * e + p[2] * c;
    const k = s.far / (s.far - toward);
    return [p[0] * k, -(p[1] * c - p[2] * e) * k, k];
  };
  const eye: V = [0, Math.sin(s.above), Math.cos(s.above)];

  return Array.from({ length: n }, (_, i) => {
    const part = i / (n - 1);
    const a = angleAt(part);
    // The last ones have come loose: each a little farther from the path than the one before.
    const free = Math.max(0, (part - s.loose) / (1 - s.loose));
    const off = s.fly * free * free;
    const here = add(path(a), [off * (1 + uneven(i, 6)), 0.006 * uneven(i, 3) + off * (0.5 + uneven(i, 7)), 0]);
    let u = unit(add(path(a + 0.01), path(a - 0.01), -1));
    // Upright across the path, leaning back a little, each one caught by the wind its own way.
    let v = unit(add([0, 1, -0.22], u, -dot([0, 1, -0.22], u)));
    const roll = uneven(i, 1) * (0.1 + 0.9 * free);
    v = turn(v, u, uneven(i, 2) * (0.24 + 0.7 * free));
    u = turn(u, v, 0.16 + uneven(i, 4) * (0.14 + 0.8 * free));
    const normal = unit(cross(u, v));
    [u, v] = [turn(u, normal, roll), turn(v, normal, roll)];
    const back = dot(normal, eye) < 0;
    const [x, y, k] = camera(here);
    const step = s.page / 2;
    const [ux, uy] = camera(add(here, u, step));
    const [vx, vy] = camera(add(here, v, -step));
    const size = s.page * k;
    return {
      x: r3((x + s.at[0]) * 100),
      y: r3((y + s.at[1]) * 100),
      m: [(ux - x) / (size / 2), (uy - y) / (size / 2), (vx - x) / (size / 2), (vy - y) / (size / 2)].map(r3) as Sheet["m"],
      size: r3(size * 100),
      light: r3(Math.max(0, dot(back ? [-normal[0], -normal[1], -normal[2]] : normal, LIGHT))),
      depth: Math.round(k * 1000),
      back,
    };
  });
}
