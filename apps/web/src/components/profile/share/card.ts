import { contrast } from "@spector/core";
import { qrCode } from "@spector/core/qr";

/*
 * A business card, drawn once and used twice: on the screen as the proof, and at 600 dots an inch as the file a print
 * shop gets. So what someone sees is what they get, in any alphabet their name is written in.
 *
 * Measures are in hundredths of an inch. A card is 3.5 by 2 inches, and its colour runs an eighth of an inch past every
 * edge, so a cut that's a hair off shows no white.
 */
export const CARD = { width: 350, height: 200, bleed: 12.5 } as const;
/** How far words stay from the edge. */
const EDGE = 24;
const INK = "#101828";
const QUIET = "#475467";
const WHITE = "#ffffff";

export interface CardText {
  name: string;
  title: string;
  firm: string;
  phone: string;
  email: string;
  place: string;
  /** The words beside the code, on the back. */
  beside: string;
}
export type CardField = keyof CardText;

export interface CardLook {
  /** A CSS font family list, already loaded. */
  font: string;
  /** The back's colour, as #rrggbb. */
  back: string;
  logo: HTMLImageElement | null;
}

/** Where a line sits on the card, so a click on it can find its field. */
export interface Spot {
  field: CardField;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Line {
  field: CardField;
  text: string;
  x: number;
  baseline: number;
  size: number;
  weight: number;
  color: string;
  /** The room it has. A line that needs more is set smaller, down to `least`, and only then squeezed. */
  room: number;
  least: number;
}

function set(ctx: CanvasRenderingContext2D, look: CardLook, l: Line): Spot {
  let size = l.size;
  const width = () => {
    ctx.font = `${l.weight} ${size}px ${look.font}`;
    return ctx.measureText(l.text).width;
  };
  while (width() > l.room && size - 0.5 >= l.least) size -= 0.5;
  ctx.fillStyle = l.color;
  ctx.fillText(l.text, l.x, l.baseline, l.room);
  return { field: l.field, x: l.x, y: l.baseline - size, width: Math.min(l.room, width()), height: size * 1.3 };
}

/** Points the canvas at the card, `scale` dots to a hundredth of an inch, with its bleed or without. */
function onto(ctx: CanvasRenderingContext2D, scale: number, bleed: boolean, color: string): void {
  const past = bleed ? CARD.bleed : 0;
  ctx.setTransform(scale, 0, 0, scale, past * scale, past * scale);
  ctx.fillStyle = color;
  ctx.fillRect(-past, -past, CARD.width + past * 2, CARD.height + past * 2);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
}

/** The front: who they are at the top, how to reach them at the bottom, and the firm's logo in the corner if it has one. */
export function drawFront(ctx: CanvasRenderingContext2D, scale: number, bleed: boolean, t: CardText, look: CardLook): Spot[] {
  onto(ctx, scale, bleed, WHITE);
  let room = CARD.width - EDGE * 2;
  if (look.logo && look.logo.naturalWidth > 0 && look.logo.naturalHeight > 0) {
    const shrink = Math.min(92 / look.logo.naturalWidth, 34 / look.logo.naturalHeight);
    const width = look.logo.naturalWidth * shrink;
    ctx.drawImage(look.logo, CARD.width - EDGE - width, EDGE, width, look.logo.naturalHeight * shrink);
    room -= width + 14;
  }
  const line = (field: CardField, baseline: number, size: number, weight: number, color: string, least: number): Spot[] =>
    t[field].trim() ? [set(ctx, look, { field, text: t[field].trim(), x: EDGE, baseline, size, weight, color, room, least })] : [];
  const spots = line("name", EDGE + 16, 21, 600, INK, 13);
  let at = EDGE + 33;
  for (const field of ["title", "firm"] as const) {
    const made = line(field, at, 11.5, 400, QUIET, 9);
    if (made.length > 0) at += 15;
    spots.push(...made);
  }
  // Up from the bottom edge, so one line sits as low as three do.
  room = CARD.width - EDGE * 2;
  at = CARD.height - EDGE;
  for (const field of ["place", "email", "phone"] as const) {
    const made = line(field, at, 11, 400, INK, 8.5);
    if (made.length > 0) at -= 15;
    spots.push(...made);
  }
  return spots;
}

/** Splits words into lines that fit. */
function wrap(ctx: CanvasRenderingContext2D, text: string, room: number): string[] {
  const lines: string[] = [];
  for (const word of text.trim().split(/\s+/)) {
    const longer = lines.length > 0 ? `${lines.at(-1)} ${word}` : word;
    if (lines.length > 0 && ctx.measureText(longer).width <= room) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

/** The code's white square, and where the words beside it start. */
const TILE = 132;
const BESIDE = EDGE + TILE + 18;

/** The back: the code that opens the page, what it's for, and the page's address for someone who'd rather type it. */
export function drawBack(ctx: CanvasRenderingContext2D, scale: number, bleed: boolean, t: CardText, look: CardLook, page: { code: string; address: string }): Spot[] {
  onto(ctx, scale, bleed, look.back);
  const top = (CARD.height - TILE) / 2;
  ctx.fillStyle = WHITE;
  ctx.beginPath();
  ctx.roundRect(EDGE, top, TILE, TILE, 7);
  ctx.fill();
  const code = qrCode(page.code);
  // Whole dots, or a printer blurs the squares' edges. A reader needs four light squares all round.
  const square = Math.max(1, Math.floor((TILE * scale) / (code.length + 8))) / scale;
  const inset = (TILE - square * code.length) / 2;
  ctx.fillStyle = INK;
  code.forEach((row, y) =>
    row.forEach((on, x) => {
      if (on) ctx.fillRect(snap(EDGE + inset, scale) + x * square, snap(top + inset, scale) + y * square, square, square);
    }),
  );

  const on = contrast(look.back, WHITE) >= 4.5 ? WHITE : INK;
  const room = CARD.width - EDGE - BESIDE;
  let size = 15;
  let lines: string[] = [];
  for (; size >= 9; size -= 0.5) {
    ctx.font = `500 ${size}px ${look.font}`;
    lines = wrap(ctx, t.beside, room);
    if (lines.length * size * 1.28 <= TILE - 34 && lines.every((l) => ctx.measureText(l).width <= room)) break;
  }
  ctx.fillStyle = on;
  lines.forEach((l, i) => ctx.fillText(l, BESIDE, top + size * 0.92 + i * size * 1.28, room));

  ctx.font = `400 9px ${look.font}`;
  const slash = page.address.indexOf("/") + 1;
  const address = ctx.measureText(page.address).width <= room || slash === 0 ? [page.address] : [page.address.slice(0, slash), page.address.slice(slash)];
  address.forEach((l, i) => ctx.fillText(l, BESIDE, top + TILE - 2 - (address.length - 1 - i) * 12, room));
  return t.beside.trim() ? [{ field: "beside", x: BESIDE, y: top, width: room, height: Math.max(1, lines.length) * size * 1.28 }] : [];
}

const snap = (units: number, scale: number) => Math.round(units * scale) / scale;
