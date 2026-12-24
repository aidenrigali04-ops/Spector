/*
 * A QR code (ISO/IEC 18004) for a short piece of text, such as a web address: the squares to draw, dark or light.
 * Bytes, error correction level M (a code still reads with about 15% of it hidden or worn), versions 1 to 10, which hold
 * up to 213 bytes. qr.test.ts pins codes that a phone's reader has read back.
 */

/** Error-correction bytes in each block, and how many blocks, by version, at level M. */
const EC_BYTES = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const ALL_BYTES = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
const ALIGNED = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

/** The most bytes a code holds here. */
export const QR_MAX_BYTES = 213;

// ───────────────────────────── the bytes ─────────────────────────────

/** Multiplies in the field QR codes do their arithmetic in, GF(256) over x^8 + x^4 + x^3 + x^2 + 1. */
function times(a: number, b: number): number {
  let out = 0;
  for (let i = 7; i >= 0; i--) {
    out = (out << 1) ^ ((out >>> 7) * 0x11d);
    out ^= ((b >>> i) & 1) * a;
  }
  return out;
}

/** The Reed-Solomon polynomial of a degree, without its leading 1. */
function divisor(degree: number): number[] {
  const out = [...Array<number>(degree - 1).fill(0), 1];
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) out[j] = times(out[j]!, root) ^ (out[j + 1] ?? 0);
    root = times(root, 2);
  }
  return out;
}

function remainder(data: number[], by: number[]): number[] {
  const out = by.map(() => 0);
  for (const byte of data) {
    const factor = byte ^ out.shift()!;
    out.push(0);
    by.forEach((c, i) => (out[i]! ^= times(c, factor)));
  }
  return out;
}

/** The text's bytes with their header and padding, split into blocks, each with its error correction, and shuffled together. */
function codewords(bytes: Uint8Array, version: number): number[] {
  const ec = EC_BYTES[version - 1]!;
  const blocks = BLOCKS[version - 1]!;
  const all = ALL_BYTES[version - 1]!;
  const room = all - ec * blocks;

  const bits: number[] = [];
  const put = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4); // Bytes.
  put(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, room * 8 - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < room * 8; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = Array.from({ length: room }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((sum, b) => sum * 2 + b, 0));

  // The first blocks are a byte shorter when the bytes don't share out evenly.
  const short = blocks - (all % blocks);
  const length = Math.floor(all / blocks) - ec;
  const by = divisor(ec);
  const parts: { data: number[]; ec: number[] }[] = [];
  for (let i = 0, at = 0; i < blocks; i++) {
    const own = data.slice(at, (at += length + (i < short ? 0 : 1)));
    parts.push({ data: own, ec: remainder(own, by) });
  }
  const out: number[] = [];
  for (let i = 0; i <= length; i++) for (const p of parts) if (i < p.data.length) out.push(p.data[i]!);
  for (let i = 0; i < ec; i++) for (const p of parts) out.push(p.ec[i]!);
  return out;
}

// ───────────────────────────── the squares ─────────────────────────────

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** How hard a finished code would be to read, by the standard's four rules: long runs, solid squares, false corners, and too much of one shade. */
function penalty(dark: boolean[][]): number {
  const size = dark.length;
  let score = 0;
  for (const at of [(i: number, j: number) => dark[i]![j]!, (i: number, j: number) => dark[j]![i]!])
    for (let i = 0; i < size; i++) {
      let line = "";
      for (let j = 0; j < size; j++) line += at(i, j) ? "1" : "0";
      for (const run of line.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2;
      // The corner squares' 1:1:3:1:1 pattern with four light squares on a side. The code's edge counts as light.
      const padded = `0000${line}0000`;
      for (let j = 0; j + 11 <= padded.length; j++) if (["10111010000", "00001011101"].includes(padded.slice(j, j + 11))) score += 40;
    }
  for (let y = 0; y + 1 < size; y++)
    for (let x = 0; x + 1 < size; x++) if (dark[y]![x] === dark[y]![x + 1] && dark[y]![x] === dark[y + 1]![x] && dark[y]![x] === dark[y + 1]![x + 1]) score += 3;
  const share = dark.flat().filter(Boolean).length / size ** 2;
  return score + Math.floor(Math.abs(share * 100 - 50) / 5) * 10;
}

/** The code for `text`, row by row: true is a dark square. Draw it with four light squares all round, or readers miss it. */
export function qrCode(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const version = ALL_BYTES.findIndex((all, i) => bytes.length <= all - EC_BYTES[i]! * BLOCKS[i]! - (i < 9 ? 2 : 3)) + 1;
  if (version === 0) throw new RangeError(`A code holds up to ${QR_MAX_BYTES} bytes`);
  const size = version * 4 + 17;
  const dark = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  /** Squares with a job of their own, which hold no text and aren't masked. */
  const own = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const set = (x: number, y: number, on: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    dark[y]![x] = on;
    own[y]![x] = true;
  };

  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]] as const)
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) set(cx + dx, cy + dy, ![2, 4].includes(Math.max(Math.abs(dx), Math.abs(dy))));
  const marks = ALIGNED[version - 1]!;
  const last = marks.length - 1;
  marks.forEach((cx, i) =>
    marks.forEach((cy, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return; // The corners are there.
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }),
  );

  /** Which mask was used, written twice with its own error correction. Level M is 00, so the number is the mask alone. */
  const format = (mask: number) => {
    let rest = mask;
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
    const bits = ((mask << 10) | rest) ^ 0x5412;
    const bit = (i: number) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  if (version >= 7) {
    let rest = version;
    for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
    const bits = (version << 12) | rest;
    for (let i = 0; i < 18; i++) {
      const on = ((bits >>> i) & 1) === 1;
      const far = size - 11 + (i % 3);
      const near = Math.floor(i / 3);
      set(far, near, on);
      set(near, far, on);
    }
  }

  // The text snakes up and down in columns two wide, from the bottom right, stepping over the timing column.
  const words = codewords(bytes, version);
  let n = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const up = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step++)
      for (const x of [right, right - 1]) {
        const y = up ? size - 1 - step : step;
        if (own[y]![x]) continue;
        dark[y]![x] = n < words.length * 8 && ((words[n >>> 3]! >>> (7 - (n & 7))) & 1) === 1;
        n++;
      }
  }

  const masked = MASKS.map((mask, i) => {
    format(i);
    const squares = dark.map((row, y) => row.map((on, x) => on !== (!own[y]![x] && mask(x, y))));
    return { squares, score: penalty(squares) };
  });
  return masked.reduce((best, m) => (m.score < best.score ? m : best)).squares;
}
