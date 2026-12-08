import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
import {
  CACHE_WRITE_PRICE_FACTOR,
  highestModelPrice,
  priceForModel,
  priceForServedModel,
  type ModelPrice,
} from "../profiles";
import type { StructuredRequest } from "../providers/types";
import { UnpricedModelError } from "./errors";
import { usageCost, type SpendTokens } from "./ledger";
import { processSpendStore, type SpendStore } from "./store";

/**
 * Characters per token for the input estimate. English prose runs near 4; citation-dense legal text (reporters,
 * pin cites, section signs) can fall under 3, and newer tokenizers count up to a third more. 2 over-counts all
 * of these.
 */
export const CHARS_PER_TOKEN = 2;
/** Added to every input estimate for message framing, the thinking setup and the output-format instructions. */
const INPUT_OVERHEAD_TOKENS = 1_000;

/**
 * Usage of one attempt. `model`: the served model when the provider names it; null for a fallback step that
 * names none (priced at the highest listed price); absent for the requested model's own attempt.
 */
export type AttemptUsage = SpendTokens & { model?: string | null | undefined };

const attemptPrice = (p: AttemptUsage, requested: ModelPrice): ModelPrice =>
  p.model === null ? highestModelPrice() : p.model ? (priceForServedModel(p.model) ?? highestModelPrice()) : requested;

/**
 * The worst case of one call, reserved before it is sent. `attempts`: the requested model's attempt, plus
 * any server-side fallback attempts, each priced at the highest listed price (their model is not named).
 * `outputTokens` is the full max_tokens (plus any thinking allowance outside it).
 */
export interface CallEstimate {
  inputTokens: number;
  outputTokens: number;
  /** Price all input as a cache write (125%): the request marks layers for caching. */
  cacheWrite: boolean;
  fallbackAttempts: number;
}

/** An over-estimate of a request's input tokens: system, user turn and output schema at 2 characters a token. */
export function estimateInputTokens(req: Pick<StructuredRequest<unknown>, "system" | "user" | "schema">): number {
  let schemaChars = 0;
  try {
    schemaChars = JSON.stringify(z.toJSONSchema(req.schema)).length;
  } catch {
    schemaChars = 4_000;
  }
  const userChars = typeof req.user === "string" ? req.user.length : req.user.reduce((n, b) => n + (b.type === "text" ? b.text.length : b.chars), 0);
  const chars = req.system.reduce((n, l) => n + l.text.length, 0) + userChars + schemaChars;
  return Math.ceil(chars / CHARS_PER_TOKEN) + INPUT_OVERHEAD_TOKENS;
}

/**
 * Server-side fallback attempts reserved per call with fallbacks on. "default" is a server-defined chain whose
 * length the request does not state; two hops after the requested model is assumed. A longer chain is still
 * charged in full after the call (its usage lists every hop).
 */
export const FALLBACK_HOPS = 2;

function worstCase(price: ModelPrice, e: CallEstimate): number {
  const inputFactor = e.cacheWrite ? CACHE_WRITE_PRICE_FACTOR : 1;
  return (e.inputTokens * price.inputPerMTok * inputFactor + e.outputTokens * price.outputPerMTok) / 1_000_000;
}

/**
 * Error answers the provider gives before any generation (bad request, auth, payment required, not found, too
 * large, rate limited): certainly not billed. Everything else (timeouts, aborts, dropped connections, 5xx, 408, 409, 529)
 * may follow billed work, so it keeps the worst-case charge.
 */
export const UNBILLED_STATUSES: ReadonlySet<number> = new Set([400, 401, 402, 403, 404, 413, 429]);
const certainlyNotBilled = (err: unknown) => {
  const status = typeof err === "object" && err !== null ? (err as { status?: unknown }).status : undefined;
  return typeof status === "number" && UNBILLED_STATUSES.has(status);
};

/** The reservation for one call: the requested attempt plus every fallback attempt at the highest price. */
export function worstCaseUsd(price: ModelPrice, e: CallEstimate): number {
  return worstCase(price, e) + e.fallbackAttempts * worstCase(highestModelPrice(), e);
}

/** What the choke point settled for one call: the ledger key and the dollars it recorded (0 when released). */
export type SettledSpend = SpendTokens & { key: ModelPrice["ledgerKey"]; usd: number };

const settlementWatch = new AsyncLocalStorage<(s: SettledSpend) => void>();

/** The metered call a request is being sent for: set once its request leaves (`meteredFetch`). */
const sendWatch = new AsyncLocalStorage<{ sent: boolean }>();

/**
 * The fetch the production provider clients send with: it marks the metered call it runs under as sent before the
 * request leaves, so a failure before that (building the request, its credentials) is known to be unbilled.
 */
export const meteredFetch: typeof fetch = (input, init) => {
  const attempt = sendWatch.getStore();
  if (attempt) attempt.sent = true;
  return globalThis.fetch(input, init);
};

/**
 * Runs `fn` with `onSettled` told what each `meteredCall` inside it settled (the work log's cost), so the cost
 * logged is the ledger's own number. A watcher that throws is ignored: it never changes a call.
 */
export function watchSettlements<T>(onSettled: (s: SettledSpend) => void, fn: () => Promise<T>): Promise<T> {
  return settlementWatch.run(onSettled, fn);
}

function reportSettled(s: SettledSpend): void {
  try {
    settlementWatch.getStore()?.(s);
  } catch {
    // Observation only.
  }
}

/**
 * THE CHOKE POINT. Every live provider request goes through here and nowhere else (enforced by
 * test/spend-choke-points.test.ts): price check, worst-case reservation, the request, then the actual cost.
 *
 * `model` is the binding's model (a PROVIDER_MODELS value); `resolvedModel` the id an env reference resolved to.
 * Throws UnpricedModelError or SpendCapReached before `send` is called. `send` must make exactly one attempt
 * (SDK retries off): a retry is another meteredCall with its own reservation. After `send`: its usage replaces
 * the reservation; an answer in UNBILLED_STATUSES releases it, as does any failure before the request left when
 * `sendTracked` (the client sends with `meteredFetch`, so it is known whether it did); any other failure is
 * charged at the worst case.
 */
export async function meteredCall<R>(
  ledger: SpendStore | undefined,
  call: { model: string; resolvedModel?: string; estimate: CallEstimate; signal?: AbortSignal; sendTracked?: boolean },
  send: () => Promise<R>,
  usageOf: (response: R) => AttemptUsage[],
): Promise<R> {
  const price = priceForModel(call.model, call.resolvedModel);
  if (!price) throw new UnpricedModelError();
  const l = ledger ?? (await processSpendStore());
  const worst = worstCaseUsd(price, call.estimate);
  // Already aborted: nothing will be sent, so nothing is reserved.
  if (call.signal?.aborted) throw call.signal.reason ?? new Error("The request was aborted.");
  const reservation = await l.reserve(price.ledgerKey, worst);

  let response: R;
  const attempt = { sent: false };
  try {
    response = await sendWatch.run(attempt, send);
  } catch (err) {
    // Never sent: nothing reached the provider, so nothing was billed.
    const unbilled = certainlyNotBilled(err) || (call.sendTracked === true && !attempt.sent);
    const charged = { key: price.ledgerKey, usd: worst, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
    // A ledger that can't be written keeps the reservation counted: the worst case is what it holds.
    const released = await (unbilled ? l.release(reservation) : l.settle(reservation, charged)).then(
      () => unbilled,
      () => false,
    );
    reportSettled(released ? { ...charged, usd: 0 } : charged);
    throw err;
  }

  let actual;
  try {
    const parts = usageOf(response);
    actual = {
      key: price.ledgerKey,
      usd: parts.reduce((n, p) => n + usageCost(attemptPrice(p, price), p), 0),
      inputTokens: parts.reduce((n, p) => n + p.inputTokens, 0),
      outputTokens: parts.reduce((n, p) => n + p.outputTokens, 0),
      cacheReadTokens: parts.reduce((n, p) => n + p.cacheReadTokens, 0),
      cacheWriteTokens: parts.reduce((n, p) => n + p.cacheWriteTokens, 0),
    };
  } catch {
    actual = { key: price.ledgerKey, usd: worst, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  }
  // The money is spent either way: if the ledger can't be written the reservation stays counted (fail closed).
  const settled = await l.settle(reservation, actual).then(
    () => true,
    () => false,
  );
  // Reported: what the ledger holds for this call (the worst-case reservation when the settle write failed).
  reportSettled(settled ? actual : { ...actual, usd: worst });
  return response;
}
