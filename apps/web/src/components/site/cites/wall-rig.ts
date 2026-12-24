import { BOOK, oneRow, placeOf, plan, RADIUS, REACH, rowFor, standingAt, STEP, turnTime, type Standing, type Wall } from "./wall-run";

/*
 * Turns the hero's wall of books. It writes to the books directly, one frame at a time, and does nothing between
 * turns. Someone who asked for less motion gets the end of each move at once.
 */

/** Where a book stands, `d` places from the front, and how far it's been drawn out of the row (0 to 1). */
export const stand = (d: number, out = 0) =>
  `rotateY(${(d * STEP).toFixed(4)}rad) translateZ(${(RADIUS + 64 * out).toFixed(1)}px)${out ? ` translateY(${(-0.56 * BOOK.height * out).toFixed(1)}px)` : ""}`;
export const shadeAt = (d: number) => Math.min(0.62, Math.abs(d * STEP) * 0.5).toFixed(3);
/** Long abbreviations are set smaller, to stay on the spine. */
export const sizeOf = (abbr: string) => (abbr.length <= 5 ? "l" : abbr.length <= 8 ? "m" : "s");

export interface Rig {
  /** Puts the volume in hand back, turns to another and takes that one down. Resolves once it's in hand, or once the gap is in front. */
  go(abbr: string, last: number, volume: number): Promise<void>;
  stop(): void;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t: number) => 1 - (1 - t) ** 3;

export function rigWall(ring: HTMLElement, first: { abbr: string; last: number; volume: number }): Rig {
  const books = [...ring.querySelectorAll<HTMLElement>("[data-book]")].map((el) => ({ el, shade: el.querySelector<HTMLElement>(".tome-shade")!, labels: [...el.querySelectorAll<HTMLElement>("[data-t]")], place: NaN, shown: "" }));
  const gap = ring.querySelector<HTMLElement>(".tome-gap")!;
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  let wall: Wall = oneRow(rowFor(first.abbr, first.last, first.volume, 0));
  let at = 0;
  /** The place whose book is in hand, and how far out it is. */
  let hand: number | null = 0;
  let out = 1;
  let frame = 0;
  let turn = 0;

  const label = (book: (typeof books)[number], place: number, standing: Standing) => {
    const [abbr, volume, year] = book.labels;
    abbr!.dataset.t = standing.abbr;
    volume!.dataset.t = String(standing.volume);
    year!.dataset.t = standing.year ? String(standing.year) : "";
    book.el.dataset.binding = standing.binding;
    book.el.dataset.size = sizeOf(standing.abbr);
    book.place = place;
  };

  const draw = () => {
    books.forEach((book, i) => {
      const place = placeOf(i, at);
      const d = place - at;
      const standing = Math.abs(d) <= REACH + 0.5 ? standingAt(place, wall) : null;
      if (!standing) {
        if (book.shown !== "") book.el.style.visibility = "hidden";
        book.shown = "";
        return;
      }
      const inHand = place === hand;
      const bare = (next: number) => next === hand || standingAt(next, wall) === null;
      const shown = `${standing.abbr} ${standing.volume}${inHand ? " in hand" : ""}${bare(place - 1) ? " l" : ""}${bare(place + 1) ? " r" : ""}`;
      if (shown !== book.shown) {
        label(book, place, standing);
        book.el.style.visibility = "";
        book.el.toggleAttribute("data-hand", inHand);
        // A book's side shows only where the place next to it is empty.
        book.el.dataset.sides = `${inHand || bare(place - 1) ? "l" : ""}${inHand || bare(place + 1) ? "r" : ""}`;
        book.shown = shown;
      }
      book.el.style.transform = stand(d, inHand ? out : 0);
      book.shade.style.opacity = inHand ? "0" : shadeAt(d);
    });
  };

  /** Runs `step` from 0 to 1 over `ms`. False when a later turn took over. */
  const over = (ms: number, step: (t: number) => void, mine: number) =>
    new Promise<boolean>((done) => {
      if (still.matches || ms <= 0) {
        step(1);
        done(mine === turn);
        return;
      }
      const began = performance.now();
      const tick = (now: number) => {
        if (mine !== turn) return done(false);
        const t = Math.min(1, (now - began) / ms);
        step(t);
        if (t < 1) frame = requestAnimationFrame(tick);
        else done(true);
      };
      frame = requestAnimationFrame(tick);
    });

  return {
    async go(abbr, last, volume) {
      const mine = ++turn;
      // From here on the rig moves the books: the turn the page opened with is over (cites.css).
      ring.closest<HTMLElement>(".cites-wall")!.dataset.live = "";
      gap.style.visibility = "hidden";
      if (hand !== null && out > 0) {
        const from = out;
        const back = await over(260 * from, (t) => {
          out = from * (1 - easeInOut(t));
          draw();
        }, mine);
        if (!back) return;
      }
      hand = null;
      const trip = plan({ wall, at: Math.round(at) }, abbr, last, volume);
      // A turn cut short starts from a place between two books; the wall it leaves is still the one in view.
      wall = trip.wall;
      const from = at;
      const there = await over(turnTime(trip.to - from), (t) => {
        at = from + (trip.to - from) * easeInOut(t);
        draw();
      }, mine);
      if (!there) return;
      at = trip.to;
      if (trip.gap !== null) {
        gap.style.transform = stand(0);
        gap.dataset.t = String(volume);
        gap.style.visibility = "";
        draw();
        return;
      }
      hand = trip.to;
      await over(430, (t) => {
        out = easeOut(t);
        draw();
      }, mine);
    },
    stop() {
      turn += 1;
      cancelAnimationFrame(frame);
    },
  };
}
