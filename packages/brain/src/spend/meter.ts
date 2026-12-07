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
import { defaultSpendLedger, usageCost, type SpendLedger, type SpendTokens } from "./ledger";

/** Characters per token for the input estimate: low on purpose (English runs nearer 4), so it over-counts. */
const CHARS_PER_TOKEN = 3;
/** Added to every input estimate for message framing, the thinking setup and the output-format instructions. */
const INPUT_OVERHEAD_TOKENS = 1_000;

/** Usage of one attempt; `model` is the served model when the provider names it (server-side fallbacks). */
export type AttemptUsage = SpendTokens & { model?: string | null };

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

/** An over-estimate of a request's input tokens: system, user turn and output schema at 3 characters a token. */
export function estimateInputTokens(req: Pick<StructuredRequest<unknown>, "system" | "user" | "schema">): number {
  let schemaChars = 0;
  try {
    schemaChars = JSON.stringify(z.toJSONSchema(req.schema)).length;
  } catch {
    schemaChars = 4_000;
  }
  const chars = req.system.reduce((n, l) => n + l.text.length, 0) + req.user.length + schemaChars;
  return Math.ceil(chars / CHARS_PER_TOKEN) + INPUT_OVERHEAD_TOKENS;
}

function worstCase(price: ModelPrice, e: CallEstimate): number {
  const inputFactor = e.cacheWrite ? CACHE_WRITE_PRICE_FACTOR : 1;
  return (e.inputTokens * price.inputPerMTok * inputFactor + e.outputTokens * price.outputPerMTok) / 1_000_000;
}

/** An HTTP error answer from the provider: no tokens were billed. Anything else (a dropped connection, an abort) may have been. */
const answeredWithError = (err: unknown) =>
  typeof err === "object" && err !== null && typeof (err as { status?: unknown }).status === "number";

/**
 * THE CHOKE POINT. Every live provider request goes through here and nowhere else (enforced by
 * test/spend-choke-points.test.ts): price check, worst-case reservation, the request, then the actual cost.
 *
 * `model` is the binding's model (a PROVIDER_MODELS value). Throws UnpricedModelError or SpendCapReached before
 * `send` is called. After `send`: its usage replaces the reservation; an HTTP error answer releases it; any
 * other failure is charged at the worst case (fail closed).
 */
export async function meteredCall<R>(
  ledger: SpendLedger | undefined,
  call: { model: string; estimate: CallEstimate; signal?: AbortSignal },
  send: () => Promise<R>,
  usageOf: (response: R) => AttemptUsage[],
): Promise<R> {
  const price = priceForModel(call.model);
  if (!price) throw new UnpricedModelError();
  const l = ledger ?? defaultSpendLedger();
  const worst =
    worstCase(price, call.estimate) + call.estimate.fallbackAttempts * worstCase(highestModelPrice(), call.estimate);
  // Already aborted: nothing will be sent, so nothing is reserved.
  if (call.signal?.aborted) throw call.signal.reason ?? new Error("The request was aborted.");
  const reservation = await l.reserve(price.ledgerKey, worst);

  let response: R;
  try {
    response = await send();
  } catch (err) {
    await (answeredWithError(err)
      ? l.release(reservation)
      : l.settle(reservation, { key: price.ledgerKey, usd: worst, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })
    ).catch(() => undefined); // A ledger that can't be written keeps the reservation counted.
    throw err;
  }

  let actual;
  try {
    const parts = usageOf(response);
    actual = {
      key: price.ledgerKey,
      usd: parts.reduce((n, p) => n + usageCost(p.model ? (priceForServedModel(p.model) ?? highestModelPrice()) : price, p), 0),
      inputTokens: parts.reduce((n, p) => n + p.inputTokens, 0),
      outputTokens: parts.reduce((n, p) => n + p.outputTokens, 0),
      cacheReadTokens: parts.reduce((n, p) => n + p.cacheReadTokens, 0),
      cacheWriteTokens: parts.reduce((n, p) => n + p.cacheWriteTokens, 0),
    };
  } catch {
    actual = { key: price.ledgerKey, usd: worst, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  }
  // The money is spent either way: if the ledger can't be written the reservation stays counted (fail closed).
  await l.settle(reservation, actual).catch(() => undefined);
  return response;
}
