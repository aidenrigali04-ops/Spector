import { MODEL_PRICES } from "../profiles";
import type { Attempt, RunUsage } from "../providers/types";

/** Cache writes cost more than plain input: 1.25× for the 5-minute cache, 2× for the 1-hour cache. */
const CACHE_WRITE_5M = 1.25;
const CACHE_WRITE_1H = 2;

/**
 * What one attempt cost at list prices, in millionths of a dollar (prices are per million tokens,
 * so tokens × price lands in micro-dollars). Null when it can't be known: the provider didn't say
 * whether it bills the attempt, or the model has no price in `MODEL_PRICES`.
 */
export function attemptMicros(attempt: Attempt): number | null {
  if (attempt.billed === false) return 0;
  if (attempt.billed === null) return null;
  const price = MODEL_PRICES[attempt.model];
  if (!price) return null;

  const prompt =
    attempt.inputTokens + attempt.cacheReadTokens + attempt.cacheWrite5mTokens + attempt.cacheWrite1hTokens;
  const tier = price.longPrompt && prompt > price.longPrompt.above ? price.longPrompt : price;
  return Math.round(
    attempt.inputTokens * tier.input +
      attempt.outputTokens * tier.output +
      attempt.cacheReadTokens * tier.cacheRead +
      attempt.cacheWrite5mTokens * tier.input * CACHE_WRITE_5M +
      attempt.cacheWrite1hTokens * tier.input * CACHE_WRITE_1H,
  );
}

export interface RunCost {
  /** Dollars, to six decimals: the sum of every attempt whose cost is known. */
  usd: number;
  /** Each attempt's dollars, in order; null where the cost can't be known. */
  attempts: (number | null)[];
  /** False when some attempt's cost is unknown, so `usd` is a floor rather than the total. */
  complete: boolean;
}

/** What a run cost across every attempt the API made. Parts are rounded first, so they add up. */
export function costOfRun(usage: RunUsage): RunCost {
  const micros = usage.attempts.map(attemptMicros);
  const total = micros.reduce<number>((sum, m) => sum + (m ?? 0), 0);
  return {
    usd: total / 1e6,
    attempts: micros.map((m) => (m === null ? null : m / 1e6)),
    complete: micros.every((m) => m !== null),
  };
}
