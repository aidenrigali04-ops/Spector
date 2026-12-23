import { COLLEAGUES, label, pose, type Colleague } from "./wires";

/*
 * What moves in the Messages hero: strings pulled tight and let go, the label turning over, and words running down the
 * line. It writes to the drawing directly, one frame at a time, and sleeps when everything has settled. Someone who
 * asked for less motion gets the end of each move at once.
 */

type Strand = Colleague | "you";
const STRANDS: readonly Strand[] = ["you", ...COLLEAGUES];
/** How fast words run, in the drawing's units a second. */
const SPEED = 430;

export interface Rig {
  /** These people are on the line now; everyone else's string comes off the knot. */
  hold(on: readonly Colleague[], name: string): void;
  /** Someone touched a string. */
  pluck(who: Strand, by: number): void;
  /** Words go down the line. `arrived` is told about each person as the words come out of their cup. */
  send(text: string, arrived: (who: Colleague, last: boolean) => void): void;
  /** Whatever is on its way is dropped. */
  hush(): void;
  stop(): void;
}

export function rigUp(svg: SVGSVGElement, first: readonly Colleague[]): Rig {
  const find = <T extends SVGElement>(part: string) => svg.querySelector<T>(`[data-part="${part}"]`)!;
  const parts = STRANDS.map((who) => ({
    who,
    cup: find<SVGGElement>(`cup-${who}`),
    string: find<SVGPathElement>(`string-${who}`),
    twist: find<SVGPathElement>(`twist-${who}`),
    words: find<SVGTextPathElement>(`words-${who}`),
    held: { at: who === "you" || first.includes(who) ? 1 : 0, speed: 0, to: who === "you" || first.includes(who) ? 1 : 0 },
    stir: 0,
    nod: { at: 0, speed: 0 },
  }));
  const tag = find<SVGGElement>("label");
  const tagText = find<SVGTextElement>("label-name");
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  let turn: { since: number; name: string } | null = null;
  let trip: { text: string; since: number; width: number; lead: number; lengths: Map<Strand, number>; left: Set<Colleague>; split: boolean; arrived: (who: Colleague, last: boolean) => void } | null = null;
  let frame = 0;
  let last = 0;

  const draw = (now: number) => {
    for (const p of parts) {
      const bend = p.stir * Math.sin(now / 15);
      const { cup, string } = pose(p.who, p.held.at, bend);
      p.cup.setAttribute("transform", `${cup} translate(${p.nod.at.toFixed(2)} 0)`);
      p.string.setAttribute("d", string);
      p.twist.setAttribute("d", string);
      if (p.who === "you") {
        const { at, slope } = label(bend);
        const over = turn ? Math.cos(Math.min(1, (now - turn.since) / 460) * Math.PI) : 1;
        tag.setAttribute("transform", `translate(${at.join(" ")}) rotate(${slope}) scale(1 ${Math.abs(over).toFixed(3)})`);
      }
    }
  };
  const clearWords = () => {
    trip = null;
    for (const p of parts) p.words.setAttribute("startOffset", "-2000");
  };

  const travel = (now: number) => {
    if (!trip) return;
    const front = ((now - trip.since) / 1000) * SPEED;
    const past = front - trip.lead;
    if (past > 0 && !trip.split) {
      trip.split = true;
      for (const p of parts) if (p.who !== "you" && trip.left.has(p.who)) p.stir = Math.max(p.stir, 3);
    }
    let running = front - trip.width < trip.lead;
    const { arrived, width, lengths, left } = trip;
    for (const p of parts) {
      const length = lengths.get(p.who);
      if (length === undefined) continue;
      const at = p.who === "you" ? front : past;
      p.words.setAttribute("startOffset", (at - width).toFixed(1));
      if (at - width < length) running = true;
      if (p.who !== "you" && left.has(p.who) && at > length + Math.min(60, width * 0.4)) {
        left.delete(p.who);
        p.nod.speed += 120;
        arrived(p.who, left.size === 0);
      }
    }
    if (!running) clearWords();
  };

  const tick = (now: number) => {
    const dt = Math.min(0.032, (now - last) / 1000 || 0.016);
    last = now;
    let busy = trip !== null;
    for (const p of parts) {
      // Pulled tight it snaps to; let go it falls and swings.
      const [pull, drag] = p.held.to ? [210, 15] : [70, 6];
      for (let i = 0; i < 4; i++) {
        p.held.speed += ((p.held.to - p.held.at) * pull - p.held.speed * drag) * (dt / 4);
        p.held.at += p.held.speed * (dt / 4);
        p.nod.speed += (-p.nod.at * 260 - p.nod.speed * 14) * (dt / 4);
        p.nod.at += p.nod.speed * (dt / 4);
      }
      p.stir *= Math.exp(-5.5 * dt);
      if (Math.abs(p.held.to - p.held.at) + Math.abs(p.held.speed) < 0.004) Object.assign(p.held, { at: p.held.to, speed: 0 });
      if (Math.abs(p.nod.at) + Math.abs(p.nod.speed) < 0.1) Object.assign(p.nod, { at: 0, speed: 0 });
      if (p.stir < 0.08) p.stir = 0;
      if (p.held.at !== p.held.to || p.nod.at || p.nod.speed || p.stir) busy = true;
    }
    if (turn) {
      const gone = now - turn.since;
      if (gone > 230 && tagText.textContent !== turn.name) tagText.textContent = turn.name;
      if (gone > 460) turn = null;
      busy = true;
    }
    travel(now);
    draw(now);
    frame = busy ? requestAnimationFrame(tick) : 0;
  };
  const wake = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  return {
    hold(on, name) {
      clearWords();
      for (const p of parts) if (p.who !== "you") p.held.to = on.includes(p.who) ? 1 : 0;
      if (still.matches) {
        for (const p of parts) Object.assign(p.held, { at: p.held.to, speed: 0 });
        tagText.textContent = name;
        draw(0);
        return;
      }
      for (const p of parts) if (p.held.to && p.held.at < 0.9) p.stir = 7;
      turn = { since: performance.now(), name };
      wake();
    },
    pluck(who, by) {
      if (still.matches) return;
      const p = parts.find((one) => one.who === who)!;
      p.stir = Math.max(p.stir, by);
      wake();
    },
    send(text, arrived) {
      clearWords();
      const on = parts.filter((p) => p.held.to);
      const ears = on.flatMap((p) => (p.who === "you" ? [] : [p.who]));
      if (still.matches) {
        ears.forEach((who, i) => arrived(who, i === ears.length - 1));
        return;
      }
      for (const p of on) p.words.textContent = text;
      // Measured tight, even if a string is still on its way to the knot.
      const lengths = new Map(on.map((p) => [p.who, p.string.getTotalLength()] as const));
      const width = (on[0]!.words.parentNode as SVGTextElement).getComputedTextLength() || text.length * 9;
      trip = { text, since: performance.now(), width, lead: lengths.get("you")!, lengths, left: new Set(ears), split: false, arrived };
      parts[0]!.stir = Math.max(parts[0]!.stir, 4);
      parts[0]!.nod.speed += 90;
      wake();
    },
    hush: clearWords,
    stop() {
      cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}
