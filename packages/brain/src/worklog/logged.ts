import { listedPriceForModel } from "../profiles";
import {
  BrainError,
  type StructuredModel,
  type StructuredRequest,
  type StructuredResult,
  type TextModel,
  type TextRequest,
  type TextResult,
} from "../providers/types";
import { watchSettlements, type SettledSpend } from "../spend/meter";
import type { WorkLogEntry, WorkLogSink, WorkOutcome } from "./entry";
import type { CallContext } from "./purposes";

/** Process-wide: whether the first lost row has been reported, and how many were lost since. */
let warned = false;
let lostSinceWarning = 0;

/** Tests only: lets the once-per-process warning fire again. */
export function resetWorkLogWarning(): void {
  warned = false;
  lostSinceWarning = 0;
}

/** The first lost row is reported at once (run id only, no error detail: it could hold ids or text); later ones are counted. */
function lost(runId: string | null): void {
  if (warned) {
    lostSinceWarning++;
    return;
  }
  warned = true;
  console.error("Writing the AI work log failed; calls go on unlogged.", runId ? { runId } : {});
}

function reportLost(): void {
  if (lostSinceWarning === 0) return;
  console.error("AI work log rows lost since the first failure:", { count: lostSinceWarning });
  lostSinceWarning = 0;
}

export interface LoggedModel extends StructuredModel, Partial<TextModel> {
  /** Waits for every entry handed to the sink so far, then reports any rows lost since the first failure. Never throws. */
  flush(): Promise<void>;
}

/** What a log entry reads from a request, structured or free text. */
type LoggedRequest = Pick<StructuredRequest<unknown>, "binding" | "context" | "signal">;
type LoggedResult = Pick<StructuredResult<unknown>, "usage" | "servedByFallback">;

/**
 * `inner`, with one work-log entry per call: timed, its outcome, tokens and the cost the spend ledger settled
 * (`watchSettlements`; 0 when no live call was made, as in fixture mode). An aborted call is `stopped`. The
 * sink is never awaited (an entry held for a decision, `CallContext.heldFor`, waits for it), and nothing about logging (building the entry, the sink) can reach the caller: the
 * result or error is exactly `inner`'s.
 */
export function loggedModel(inner: StructuredModel & Partial<TextModel>, sink: WorkLogSink, now: () => Date = () => new Date()): LoggedModel {
  const pending = new Set<Promise<void>>();

  const log = (req: LoggedRequest, started: Date | null, settled: SettledSpend[], outcome: WorkOutcome, result: LoggedResult | undefined, firstText: Date | null) => {
    const c: CallContext = req.context ?? {};
    try {
      if (!started) throw new Error("no start time");
      const sum = (k: "usd" | "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens") => settled.reduce((n, s) => n + s[k], 0);
      const entry: WorkLogEntry = {
        at: started.toISOString(),
        purpose: c.purpose ?? "unspecified",
        firmId: c.firmId ?? null,
        memberId: c.memberId ?? null,
        matterId: c.matterId ?? null,
        runId: c.runId ?? null,
        conversationId: c.conversationId ?? null,
        tier: settled.at(-1)?.key ?? listedPriceForModel(req.binding.model)?.ledgerKey ?? null,
        inputTokens: settled.length ? sum("inputTokens") : (result?.usage.inputTokens ?? 0),
        outputTokens: settled.length ? sum("outputTokens") : (result?.usage.outputTokens ?? 0),
        cacheReadTokens: settled.length ? sum("cacheReadTokens") : (result?.usage.cacheReadTokens ?? 0),
        cacheWriteTokens: settled.length ? sum("cacheWriteTokens") : (result?.usage.cacheWriteTokens ?? 0),
        costUsd: sum("usd"),
        durationMs: Math.max(0, now().getTime() - started.getTime()),
        firstTokenMs: firstText ? Math.max(0, firstText.getTime() - started.getTime()) : null,
        servedByFallback: result?.servedByFallback ?? false,
        outcome,
      };
      const p = Promise.resolve(sink.record(entry)).catch(() => lost(entry.runId));
      pending.add(p);
      void p.finally(() => pending.delete(p));
    } catch {
      lost(c.runId ?? null);
    }
  };

  /**
   * One call, timed and logged: its outcome is `stopped` when its signal was aborted. `firstText` says when the
   * first streamed text arrived (null for an answer that was not streamed).
   */
  const run = async <R extends LoggedResult>(req: LoggedRequest, call: () => Promise<R>, firstText: () => Date | null = () => null): Promise<R> => {
    let started: Date | null = null;
    try {
      started = now();
    } catch {
      // Logged without a start time: the entry is lost, the call goes on.
    }
    const settled: SettledSpend[] = [];
    // Held for a decision (`CallContext.heldFor`): logged once it is made, `discarded` when the answer went unused.
    // `flush` waits for it, so the entry is written with the rest.
    const logNow = (outcome: WorkOutcome, result: LoggedResult | undefined) => {
      const first = firstText();
      const held = req.context?.heldFor;
      if (!held) return log(req, started, settled, outcome, result, first);
      const p = held.then(
        (used) => log(req, started, settled, used ? outcome : "discarded", result, first),
        () => log(req, started, settled, outcome, result, first),
      );
      pending.add(p);
      void p.finally(() => pending.delete(p));
    };
    let result: R;
    try {
      result = await watchSettlements((s) => settled.push(s), call);
    } catch (err) {
      logNow(req.signal?.aborted ? "stopped" : err instanceof BrainError ? err.code : "error", undefined);
      throw err;
    }
    logNow("ok", result);
    return result;
  };

  /**
   * A call logged with when its first text arrived: free text always streams; a structured answer streams only
   * when its output budget is too large to wait for (otherwise its time stays null: nothing arrives before the
   * whole answer). Reading the clock never reaches the stream.
   */
  const timed = <Q extends { onText?: (delta: string) => void } & LoggedRequest, R extends LoggedResult>(req: Q, call: (r: Q) => Promise<R>): Promise<R> => {
    let first: Date | null = null;
    const onText = (delta: string) => {
      if (first === null && delta) {
        try {
          first = now();
        } catch {
          // Logged without a first-token time.
        }
      }
      req.onText?.(delta);
    };
    return run(req, () => call({ ...req, onText }), () => first);
  };

  const generate = inner.generate.bind(inner);
  const generateText = inner.generateText?.bind(inner);
  return {
    generate: <T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> => timed(req, generate<T>),
    ...(generateText ? { generateText: (req: TextRequest): Promise<TextResult> => timed(req, generateText) } : {}),
    async flush() {
      try {
        while (pending.size) await Promise.all([...pending]);
      } catch {
        // Each pending write already handles its own failure.
      }
      reportLost();
    },
  };
}

/** `model` with the app's ids added to every request's context (the caller's purpose is kept), free text included. */
export function withCallContext<M extends StructuredModel & Partial<TextModel>>(model: M, ids: Omit<CallContext, "purpose">): StructuredModel & Partial<TextModel> {
  const generateText = model.generateText?.bind(model);
  return {
    generate: (req) => model.generate({ ...req, context: { ...req.context, ...ids } }),
    ...(generateText ? { generateText: (req: TextRequest) => generateText({ ...req, context: { ...req.context, ...ids } }) } : {}),
  };
}
