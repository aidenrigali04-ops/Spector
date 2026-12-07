/*
 * A client's next matter number, following the pattern its matters already use: "1001.009" and
 * "1001.014" give "1001.015", keeping the zero padding. Firms number matters their own way, so this
 * is only a suggestion; the person can always type another.
 */

/** A number's pattern (everything before its last run of digits) and that run. */
const TRAILING_DIGITS = /^(.*?)(\d+)$/;

interface Pattern {
  count: number;
  highest: bigint;
  /** The widest run of digits seen, so "009" stays three digits wide. */
  width: number;
  /** Where its latest number sits in the list. */
  latest: number;
}

/**
 * The number after the highest in the pattern most of `numbers` follow; on a tie, the pattern of
 * the latest, so pass them oldest first. Null when there are none, or none ends in digits.
 */
export function nextMatterNumber(numbers: string[]): string | null {
  const patterns = new Map<string, Pattern>();
  numbers.forEach((number, i) => {
    const match = TRAILING_DIGITS.exec(number.trim());
    if (!match) return;
    const [, prefix = "", digits = ""] = match;
    const value = BigInt(digits);
    const seen = patterns.get(prefix);
    patterns.set(prefix, {
      count: (seen?.count ?? 0) + 1,
      highest: seen && seen.highest > value ? seen.highest : value,
      width: Math.max(seen?.width ?? 0, digits.length),
      latest: i,
    });
  });
  let best: [string, Pattern] | null = null;
  for (const entry of patterns) {
    const [, p] = entry;
    if (!best || p.count > best[1].count || (p.count === best[1].count && p.latest > best[1].latest)) best = entry;
  }
  if (!best) return null;
  const [prefix, { highest, width }] = best;
  return prefix + (highest + BigInt(1)).toString().padStart(width, "0");
}
