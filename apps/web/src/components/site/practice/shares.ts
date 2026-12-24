/*
 * Who owns a young company after each paper it signs, from its charter to its first priced round. The money divided by
 * the cap is what a SAFE takes of everything there is before the round, options included, the way the free SAFE in the
 * library counts it; a round priced under the cap converts it at the round's price. Left out, and the page says so:
 * discounts, notes, and a pool made larger in the round.
 */

export interface Deal {
  /** The first founder's part of the founders' shares, in percent. */
  first: number;
  /** The option plan's part of the company, in percent. */
  pool: number;
  angel: number;
  cap: number;
  round: number;
  pre: number;
}

export const DEAL: Deal = { first: 60, pool: 10, angel: 500_000, cap: 5_000_000, round: 4_000_000, pre: 16_000_000 };

export const STEPS = ["charter", "founders", "plan", "safe", "round"] as const;
export type Step = (typeof STEPS)[number];

export interface Owner {
  id: "nobody" | "first" | "second" | "pool" | "safe" | "round";
  share: number;
}

const has = (at: Step, step: Step) => STEPS.indexOf(at) >= STEPS.indexOf(step);

/** What stops the numbers from working, in words, or nothing. */
export function trouble(d: Deal, at: Step): string | null {
  if (at === "founders" && !(d.first >= 1 && d.first <= 99)) return "Give Kai between 1% and 99%.";
  if (at === "plan" && !(d.pool >= 0 && d.pool <= 50)) return "Set aside between nothing and 50%.";
  if (at === "safe" && !(d.angel > 0 && d.cap > d.angel)) return "The cap has to be more than the money going in.";
  if (at === "round" && !(d.round > 0 && d.pre > 0)) return "Put in the money and what the company is worth without it.";
  if (at === "round" && d.pre <= d.angel) return "The company has to be worth more than the SAFE put in.";
  return null;
}

/** What a SAFE takes before the round's own shares. */
export const safeShare = (d: Deal, at: Step) => d.angel / (at === "round" ? Math.min(d.cap, d.pre) : d.cap);

export function owners(d: Deal, at: Step): Owner[] {
  if (at === "charter") return [{ id: "nobody", share: 1 }];
  let left = 1;
  const later: Owner[] = [];
  if (has(at, "round")) {
    const share = d.round / (d.pre + d.round);
    later.unshift({ id: "round", share });
    left -= share;
  }
  if (has(at, "safe")) {
    const share = left * safeShare(d, at);
    later.unshift({ id: "safe", share });
    left -= share;
  }
  if (has(at, "plan")) {
    const share = (left * d.pool) / 100;
    if (share > 0) later.unshift({ id: "pool", share });
    left -= share;
  }
  return [{ id: "first", share: (left * d.first) / 100 }, { id: "second", share: left * (1 - d.first / 100) }, ...later];
}

/** What the two founders have between them. */
export const founders = (d: Deal, at: Step) => (at === "charter" ? 0 : owners(d, at).reduce((n, o) => n + (o.id === "first" || o.id === "second" ? o.share : 0), 0));

/** Shares in percent to one decimal that still add up to 100. */
export function percents(list: readonly Owner[]): number[] {
  const tenths = list.map((o) => o.share * 1000);
  const down = tenths.map(Math.floor);
  let short = 1000 - down.reduce((a, b) => a + b, 0);
  const next = tenths.map((t, i) => [t - Math.floor(t), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of next) if (short-- > 0) down[i]!++;
  return down.map((n) => n / 10);
}

export const sayPercent = (share: number) => `${(Math.round(share * 1000) / 10).toLocaleString("en-US")}%`;
export const money = (n: number) => `$${n.toLocaleString("en-US")}`;

/** What the last paper did to the founders, and the sum behind it. */
export function told(d: Deal, at: Step): { say: string; why: string } {
  if (at === "charter") return { say: "The company exists, and nobody owns it yet.", why: "The charter lets it issue 10,000,000 shares. The first ones are sold in the next paper." };
  const now = founders(d, at);
  if (at === "founders") return { say: `Kai has ${sayPercent(d.first / 100)}, June has ${sayPercent(1 - d.first / 100)}.`, why: "It’s the most either of them will ever own. Each paper after this one makes room for somebody else." };
  const was = founders(d, STEPS[STEPS.indexOf(at) - 1]!);
  const say = `The founders go from ${sayPercent(was)} to ${sayPercent(now)}.`;
  if (at === "plan") return { say, why: "The shares wait in the plan until somebody earns them, but everyone counts them from today." };
  if (at === "safe") return { say, why: `${money(d.angel)} is ${sayPercent(safeShare(d, at))} of ${money(d.cap)}. That’s what the SAFE takes, whatever the next round is worth over the cap.` };
  const under = d.pre < d.cap ? ` The round is priced under the cap, so the SAFE converts at the round’s price: ${sayPercent(safeShare(d, at))} before the new money.` : "";
  return { say, why: `${money(d.round)} is ${sayPercent(d.round / (d.pre + d.round))} of the ${money(d.pre + d.round)} the company is worth with it. The SAFE turns into shares first, then everyone makes room.${under}` };
}
